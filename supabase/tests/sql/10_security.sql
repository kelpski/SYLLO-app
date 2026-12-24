-- Phase 8B security invariants: shared rate limiter, RLS/policy coverage, SECURITY DEFINER hygiene.
begin;

-- ── consume_rate_limit (service role) ───────────────────────────────────────
select tests.authenticate_as_service();

do $$
declare
  k  text := encode(sha256('test:route:user:1'::bytea), 'hex');
  k2 text := encode(sha256('test:route:user:2'::bytea), 'hex');
  r  record;
  i  integer;
begin
  for i in 1..3 loop
    select * into r from public.consume_rate_limit(k, 3, 60);
    assert r.allowed, format('request %s within the limit is allowed', i);
    assert r.remaining = 3 - i, format('remaining after %s = %s', i, r.remaining);
    assert r.current_count = i, 'count increments';
  end loop;
  select * into r from public.consume_rate_limit(k, 3, 60);
  assert not r.allowed, '4th request over the limit is refused';
  assert r.remaining = 0, 'remaining never negative';
  assert r.reset_at > now() and r.reset_at <= now() + interval '60 seconds', format('reset within the window: %s', r.reset_at);

  -- other keys and other window lengths are counted separately
  select * into r from public.consume_rate_limit(k2, 3, 60);
  assert r.allowed and r.current_count = 1, 'other key has its own bucket';
  select * into r from public.consume_rate_limit(k, 3, 3600);
  assert r.allowed and r.current_count = 1, 'other window length has its own bucket';

  -- one row per (key, window, window_start); counts are shared, not per call
  assert (select count from public.rate_limit_buckets where key_hash = k and window_seconds = 60) = 4, 'bucket holds the shared count';
end;
$$;

-- raw identifiers (IPs, emails, ids) are refused: only 64-char hex digests are stored
do $$
begin
  perform tests.assert_fails($q$select * from public.consume_rate_limit('203.0.113.7', 10, 60)$q$, '22023', 'raw IP key');
  perform tests.assert_fails($q$select * from public.consume_rate_limit('anna@example.lv', 10, 60)$q$, '22023', 'raw email key');
  perform tests.assert_fails($q$select * from public.consume_rate_limit(upper(encode(sha256('x'::bytea), 'hex')), 10, 60)$q$, '22023', 'uppercase digest');
  perform tests.assert_fails($q$select * from public.consume_rate_limit(encode(sha256('x'::bytea), 'hex'), 0, 60)$q$, '22023', 'zero limit');
  perform tests.assert_fails($q$select * from public.consume_rate_limit(encode(sha256('x'::bytea), 'hex'), 10, 0)$q$, '22023', 'zero window');
  perform tests.assert_fails($q$select * from public.consume_rate_limit(encode(sha256('x'::bytea), 'hex'), 10, 700000)$q$, '22023', 'window over 7 days');
  perform tests.assert_fails($q$insert into public.rate_limit_buckets (key_hash, window_seconds, window_start, expires_at) values ('1.2.3.4', 60, now(), now())$q$, '23514', 'table check rejects raw keys');
end;
$$;

select tests.reset_auth();

-- every key stored so far is a digest
do $$
begin
  assert not exists (select 1 from public.rate_limit_buckets where key_hash !~ '^[0-9a-f]{64}$'), 'only digests stored';
end;
$$;

-- ── clients cannot use the limiter or read its table ────────────────────────
select tests.create_user(tests.alice(), 'alice@example.test');
select tests.authenticate_as(tests.alice());
do $$
begin
  perform tests.assert_fails($q$select * from public.consume_rate_limit(encode(sha256('x'::bytea), 'hex'), 10, 60)$q$, '42501', 'authenticated cannot consume');
  perform tests.assert_fails('select count(*) from public.rate_limit_buckets', '42501', 'authenticated cannot read buckets');
  perform tests.assert_fails($q$delete from public.rate_limit_buckets$q$, '42501', 'authenticated cannot delete buckets');
  perform tests.assert_fails('select public.purge_rate_limit_buckets()', '42501', 'authenticated cannot purge buckets');
end;
$$;
select tests.reset_auth();

set local role anon;
do $$
begin
  perform tests.assert_fails($q$select * from public.consume_rate_limit(encode(sha256('x'::bytea), 'hex'), 10, 60)$q$, '42501', 'anon cannot consume');
  perform tests.assert_fails('select count(*) from public.rate_limit_buckets', '42501', 'anon cannot read buckets');
end;
$$;
reset role;

-- ── purge: ended windows go, current ones stay ──────────────────────────────
insert into public.rate_limit_buckets (key_hash, window_seconds, window_start, count, expires_at)
values (encode(sha256('old'::bytea), 'hex'), 60, now() - interval '3 hours', 5, now() - interval '3 hours' + interval '60 seconds');

select tests.authenticate_as_service();
create temporary table purge_rl as select public.purge_expired_data() as r;
select tests.reset_auth();

do $$
declare
  r jsonb := (select r from purge_rl);
begin
  assert (r -> 'counts' ->> 'rate_limit_buckets')::int = 1, format('one ended bucket purged: %s', r -> 'counts');
  assert not exists (select 1 from public.rate_limit_buckets where key_hash = encode(sha256('old'::bytea), 'hex')), 'old bucket gone';
  assert exists (select 1 from public.rate_limit_buckets where key_hash = encode(sha256('test:route:user:1'::bytea), 'hex')), 'current bucket kept';
end;
$$;

-- ── RLS coverage: every public table has RLS and a policy, or is explicitly server-only ──
do $$
declare
  server_only constant text[] := array['billing_events', 'rate_limit_buckets'];
  no_policy text[];
  leaky text[];
  t text;
begin
  assert not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  ), 'a public table has RLS disabled';

  select array_agg(c.relname order by c.relname) into no_policy
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
    and c.relname <> all (server_only);
  assert no_policy is null, format('tables with RLS but no policy and not declared server-only: %s', no_policy);

  -- server-only tables: no client privileges at all
  foreach t in array server_only loop
    if has_table_privilege('authenticated', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE') then
      leaky := array_append(leaky, t);
    end if;
  end loop;
  assert leaky is null, format('server-only tables reachable by clients: %s', leaky);

  -- views in public would bypass RLS unless security_invoker; there should be none
  assert not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = 'public' and c.relkind in ('v', 'm')), 'unexpected view in public';
end;
$$;

-- ── SECURITY DEFINER hygiene ────────────────────────────────────────────────
do $$
declare
  bad text[];
  callable text[];
  -- Definer functions clients may call directly; each one scopes itself to auth.uid().
  client_callable constant text[] := array['delete_my_account', 'register_device_token'];
begin
  -- every definer function pins search_path (no schema-shadowing attacks)
  select array_agg(p.proname) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  assert bad is null, format('SECURITY DEFINER functions without search_path: %s', bad);

  -- anon can execute no definer function (trigger functions cannot be called directly)
  select array_agg(p.proname) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('anon', p.oid, 'EXECUTE');
  assert bad is null, format('anon can execute SECURITY DEFINER functions: %s', bad);

  -- authenticated can execute only the allow-listed definer functions
  select array_agg(p.proname order by p.proname) into callable
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    and p.proname <> all (client_callable);
  assert callable is null, format('authenticated can execute server-only definer functions: %s', callable);

  -- service-role-only helpers
  assert not has_function_privilege('authenticated', 'public.increment_ai_usage(uuid, public.ai_usage_kind, date, integer, bigint, bigint)', 'EXECUTE'), 'increment_ai_usage is server-only';
  assert not has_function_privilege('authenticated', 'public.purge_expired_data(interval, interval, interval)', 'EXECUTE'), 'purge is server-only';
  assert has_function_privilege('service_role', 'public.consume_rate_limit(text, integer, integer)', 'EXECUTE'), 'service role can consume';
end;
$$;

rollback;
