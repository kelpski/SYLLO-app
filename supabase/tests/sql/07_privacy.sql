-- export_my_data, delete_my_account and purge_expired_data.
begin;

select tests.create_user(tests.alice(), 'alice@example.test', '{"preferred_name":"Alise"}');
select tests.create_user(tests.bob(), 'bob@example.test', '{"preferred_name":"Bobs"}');

do $$
declare s uuid; d uuid; t uuid; c uuid;
begin
  insert into public.subjects (user_id, name) values (tests.alice(), 'Ķīmija') returning id into s;
  insert into public.tasks (user_id, subject_id, title) values (tests.alice(), s, 'Alice task');
  insert into public.school_connections (user_id, provider, access_token_ref, refresh_token_ref)
    values (tests.alice(), 'eklase', 'vault:secret-a', 'vault:secret-r');
  insert into public.ai_conversations (user_id, title) values (tests.alice(), 'Chat') returning id into c;
  insert into public.ai_action_logs (user_id, conversation_id, tool_name, confirmation_token) values (tests.alice(), c, 'x', 'tok-hash');
  insert into public.subjects (user_id, name) values (tests.bob(), 'Bob subject');
  insert into public.tasks (user_id, title) values (tests.bob(), 'Bob task');

  -- retention fixtures: old soft-deleted rows, recent soft-deleted rows, import uploads
  insert into public.tasks (user_id, title, deleted_at) values (tests.alice(), 'old deleted', now() - interval '31 days') returning id into t;
  insert into public.task_attachments (user_id, task_id, storage_path, file_name) values (tests.alice(), t, tests.alice() || '/att/old.pdf', 'old.pdf');
  insert into public.tasks (user_id, title, deleted_at) values (tests.alice(), 'recent deleted', now() - interval '3 days');
  insert into public.documents (user_id, title, storage_path, deleted_at)
    values (tests.alice(), 'old doc', tests.alice() || '/docs/a.pdf', now() - interval '40 days') returning id into d;
  insert into public.document_chunks (user_id, document_id, chunk_index, content) values (tests.alice(), d, 0, 'x');
  insert into public.subjects (user_id, name, deleted_at) values (tests.alice(), 'Old subject', now() - interval '60 days');
  insert into public.import_batches (user_id, kind, status, storage_paths)
    values (tests.alice(), 'screenshot', 'confirmed', array[tests.alice() || '/imp/1.png']);
  insert into public.import_batches (user_id, kind, status, storage_paths, retain_upload)
    values (tests.alice(), 'screenshot', 'confirmed', array[tests.alice() || '/imp/keep.png'], true);
  insert into public.import_batches (user_id, kind, status, storage_paths)
    values (tests.alice(), 'pdf', 'review', array[tests.alice() || '/imp/pending.pdf']);
end;
$$;

-- ── export (as Alice) ───────────────────────────────────────────────────────
select tests.authenticate_as(tests.alice(), 'alice@example.test');
create temporary table export_result as select public.export_my_data() as doc;
select tests.reset_auth();

do $$
declare
  doc jsonb := (select doc from export_result);
  txt text := doc::text;
begin
  assert doc ->> 'format' = 'syllo-export' and (doc ->> 'user_id')::uuid = tests.alice(), 'export header';
  assert doc ->> 'email' = 'alice@example.test', 'email from JWT';
  assert jsonb_array_length(doc -> 'data' -> 'profiles') = 1, 'own profile exported';
  assert jsonb_array_length(doc -> 'data' -> 'notification_preferences') = 12, 'notification prefs exported';
  assert jsonb_array_length(doc -> 'data' -> 'tasks') = 3, format('own tasks exported: %s', jsonb_array_length(doc -> 'data' -> 'tasks'));
  assert position('Bob' in txt) = 0, 'no Bob data in export';
  assert position(tests.bob()::text in txt) = 0, 'no Bob ids in export';
  assert position('vault:secret' in txt) = 0, 'token references stripped';
  assert position('tok-hash' in txt) = 0, 'confirmation tokens stripped';
  assert not (doc -> 'data' -> 'documents' -> 0 ? 'search_vector'), 'search vectors stripped';
  assert jsonb_array_length(doc -> 'data' -> 'school_connections') = 1, 'connection metadata kept';
end;
$$;

-- anonymous callers get nothing
-- Every public table that stores a user's rows must appear in the export (GDPR Art. 15/20),
-- so a new table can't be forgotten silently.
do $$
declare
  doc jsonb := (select doc from export_result);
  missing text;
begin
  select string_agg(c.table_name, ', ' order by c.table_name) into missing
  from information_schema.columns c
  join information_schema.tables tb
    on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
  where c.table_schema = 'public' and c.column_name = 'user_id'
    and not (doc -> 'data') ? c.table_name
    -- Deliberate exception: billing_events is the server-only raw webhook log from Stripe and
    -- RevenueCat (clients cannot read it). The user's billing state is exported through
    -- subscriptions, subscription_entitlements and billing_customers. Listed for legal review.
    and c.table_name not in ('billing_events');
  assert missing is null, format('tables with user data missing from export_my_data: %s', missing);
end;
$$;

do $$
begin
  perform tests.assert_fails('select public.export_my_data()', '42501', 'export without auth');
end;
$$;

-- ── purge (service role) ────────────────────────────────────────────────────
select tests.authenticate_as_service();
create temporary table purge_result as select public.purge_expired_data() as r;
select tests.reset_auth();

do $$
declare
  r jsonb := (select r from purge_result);
  paths text := (r -> 'storage_objects')::text;
begin
  assert (r -> 'counts' ->> 'tasks')::int = 1, format('one old task purged: %s', r -> 'counts');
  assert (r -> 'counts' ->> 'documents')::int = 1, 'one old document purged';
  assert (r -> 'counts' ->> 'subjects')::int = 1, 'one old subject purged';
  assert (r -> 'counts' ->> 'import_upload_files')::int = 1, 'one import upload expired';
  assert position('/docs/a.pdf' in paths) > 0, 'document file returned for storage removal';
  assert position('/att/old.pdf' in paths) > 0, 'attachment file returned for storage removal';
  assert position('/imp/1.png' in paths) > 0, 'confirmed import upload returned';
  assert position('keep.png' in paths) = 0, 'retained upload kept';
  assert position('pending.pdf' in paths) = 0, 'upload under review kept';
  assert exists (select 1 from public.tasks where title = 'recent deleted'), 'recently deleted task kept (restorable)';
  assert not exists (select 1 from public.tasks where title = 'old deleted'), 'old deleted task gone';
  assert not exists (select 1 from public.document_chunks where content = 'x' and user_id = tests.alice()), 'chunks cascade';
  assert (select original_deleted_at is not null from public.import_batches where storage_paths = array[tests.alice() || '/imp/1.png']),
    'import batch marked as original deleted';
  assert exists (select 1 from public.tasks where title = 'Bob task'), 'other users untouched';
end;
$$;

-- ── delete_my_account (as Alice) ────────────────────────────────────────────
select tests.authenticate_as(tests.alice());
select public.delete_my_account();
select tests.reset_auth();

do $$
declare
  r record;
  n bigint;
begin
  assert not exists (select 1 from auth.users where id = tests.alice()), 'auth user deleted';
  for r in select table_name from information_schema.columns
           where table_schema = 'public' and column_name = 'user_id' loop
    execute format('select count(*) from public.%I where user_id = %L', r.table_name, tests.alice()) into n;
    assert n = 0, format('%s still has %s rows for the deleted user', r.table_name, n);
  end loop;
  assert exists (select 1 from public.tasks where title = 'Bob task'), 'Bob keeps his data';
  assert exists (select 1 from public.audit_logs where action = 'account.deleted' and user_id is null), 'deletion audited without identity';
end;
$$;

rollback;
