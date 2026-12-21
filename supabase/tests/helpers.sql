-- Test helpers (test cluster only). Installed by run.sh before supabase/tests/sql/*.sql.
create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Create an auth user (fires handle_new_user). Returns the id.
create or replace function tests.create_user(p_id uuid, p_email text, p_meta jsonb default '{}'::jsonb)
returns uuid
language sql
as $$
  insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
                          email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email,
          '{"provider":"email","providers":["email"]}', p_meta, now(), '', '', '', '')
  returning id
$$;

-- Become a signed-in client (role authenticated + JWT claims), like PostgREST does.
-- Call from plain SQL: `select tests.authenticate_as('…');` and finish with `reset role;`.
create or replace function tests.authenticate_as(p_user uuid, p_email text default null)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email, 'aud', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create or replace function tests.authenticate_as_service()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

-- Run `p_sql`; assert it fails with SQLSTATE `p_state` (or any error when null).
create or replace function tests.assert_fails(p_sql text, p_state text, p_message text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_state is not null and sqlstate <> p_state then
      raise exception 'FAIL %: expected SQLSTATE %, got % (%)', p_message, p_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'FAIL %: statement succeeded but should have failed: %', p_message, p_sql;
end;
$$;

-- Run `p_sql` (an UPDATE/DELETE) and return the affected row count; privilege errors count as 0.
create or replace function tests.affected_rows(p_sql text)
returns integer
language plpgsql
as $$
declare
  n integer;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then
  return 0;
end;
$$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Fixed test identities
create or replace function tests.alice() returns uuid language sql immutable as $$ select 'a11ce000-0000-4000-8000-000000000001'::uuid $$;
create or replace function tests.bob()   returns uuid language sql immutable as $$ select 'b0b00000-0000-4000-8000-000000000002'::uuid $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Back to the migration-owner session: drop the role and the JWT claims.
create or replace function tests.reset_auth()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'none', true);
end;
$$;
grant execute on function tests.reset_auth() to anon, authenticated, service_role;
