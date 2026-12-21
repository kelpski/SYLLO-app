-- Cross-user isolation: Alice can never read, change or delete Bob's (or the demo user's) rows.
begin;

select tests.create_user(tests.alice(), 'alice@example.test', '{"preferred_name":"Alise"}');
select tests.create_user(tests.bob(), 'bob@example.test', '{"preferred_name":"Bobs"}');

-- Bob's data across the schema (inserted with migration-owner privileges)
do $$
declare
  bob uuid := tests.bob();
  s uuid; t uuid; d uuid; deck uuid; conv uuid; msg uuid; q uuid; qq uuid; att uuid; b uuid; sc uuid; cc uuid;
begin
  insert into public.subjects (user_id, name) values (bob, 'Fizika') returning id into s;
  insert into public.tasks (user_id, subject_id, title, due_date, original_instructions)
    values (bob, s, 'Bob task', current_date + 1, 'Teacher text') returning id into t;
  insert into public.task_subtasks (user_id, task_id, title) values (bob, t, 'step');
  insert into public.task_attachments (user_id, task_id, storage_path, file_name) values (bob, t, bob || '/a.pdf', 'a.pdf');
  insert into public.calendar_events (user_id, title, starts_at, ends_at) values (bob, 'Bob event', now(), now() + interval '1 hour');
  insert into public.school_lessons (user_id, subject_id, weekday, start_time, end_time) values (bob, s, 1, '08:30', '09:10');
  insert into public.study_sessions (user_id, task_id, starts_at, ends_at, planned_minutes) values (bob, t, now(), now() + interval '40 minutes', 40);
  insert into public.grades (user_id, subject_id, value) values (bob, s, 8);
  insert into public.documents (user_id, title, kind) values (bob, 'Bob notes', 'note') returning id into d;
  insert into public.document_chunks (user_id, document_id, chunk_index, content) values (bob, d, 0, 'secret bob content');
  insert into public.flashcard_decks (user_id, title) values (bob, 'Bob deck') returning id into deck;
  insert into public.flashcards (user_id, deck_id, front, back) values (bob, deck, 'q', 'a');
  insert into public.quizzes (user_id, title) values (bob, 'Bob quiz') returning id into q;
  insert into public.quiz_questions (user_id, quiz_id, prompt) values (bob, q, 'Q?') returning id into qq;
  insert into public.quiz_attempts (user_id, quiz_id) values (bob, q) returning id into att;
  insert into public.quiz_answers (user_id, attempt_id, question_id, answer) values (bob, att, qq, '"x"');
  insert into public.ai_conversations (user_id, title) values (bob, 'Bob chat') returning id into conv;
  insert into public.ai_messages (user_id, conversation_id, role, content) values (bob, conv, 'user', 'hi') returning id into msg;
  insert into public.ai_action_logs (user_id, conversation_id, message_id, tool_name, confirmation_token)
    values (bob, conv, msg, 'delete_tasks', 'bob-token-hash');
  insert into public.import_batches (user_id, kind) values (bob, 'text') returning id into b;
  insert into public.import_candidates (user_id, batch_id, title) values (bob, b, 'cand');
  insert into public.school_connections (user_id, provider, access_token_ref) values (bob, 'eklase', 'vault:bob') returning id into sc;
  insert into public.calendar_connections (user_id, provider, credentials_ref) values (bob, 'google', 'vault:bobcal') returning id into cc;
  insert into public.sync_logs (user_id, school_connection_id) values (bob, sc);
  insert into public.notifications (user_id, category, title, scheduled_for) values (bob, 'homework_deadline', 'due', now());
  insert into public.device_tokens (user_id, platform, token) values (bob, 'ios', 'bob-device-token');
  insert into public.subscriptions (user_id, provider, provider_subscription_id, status) values (bob, 'stripe', 'sub_bob', 'active');
  insert into public.subscription_entitlements (user_id, entitlement, source) values (bob, 'pro', 'stripe');
  insert into public.ai_usage (user_id, usage_date, kind, request_count) values (bob, current_date, 'chat_message', 3);
  insert into public.audit_logs (user_id, action) values (bob, 'test.event');
  insert into public.feedback (user_id, message) values (bob, 'bob feedback');
  insert into public.consent_records (user_id, consent_type, granted, policy_version) values (bob, 'privacy_policy', true, 'v1');
  insert into public.packing_items (user_id, label) values (bob, 'Bob item');
  insert into public.availability_rules (user_id, weekday, start_time, end_time) values (bob, 1, '15:00', '20:00');
  insert into public.academic_goals (user_id, title) values (bob, 'Bob goal');
end;
$$;

create temporary table before_counts as
  select c.table_name::text as table_name, 0::bigint as n
  from information_schema.columns c
  where c.table_schema = 'public' and c.column_name = 'user_id';
do $$
declare r record; cnt bigint;
begin
  for r in select table_name from before_counts loop
    execute format('select count(*) from public.%I where user_id is distinct from %L', r.table_name, tests.alice()) into cnt;
    update before_counts set n = cnt where before_counts.table_name = r.table_name;
  end loop;
end;
$$;
grant select on before_counts to authenticated;
do $$
declare covered int := (select count(*) from before_counts where n > 0);
begin
  assert covered >= 40, format('isolation fixtures cover only %s tables', covered);
end;
$$;

-- ── as Alice ────────────────────────────────────────────────────────────────
select tests.authenticate_as(tests.alice(), 'alice@example.test');

do $$
declare
  r record;
  n bigint;
  alice uuid := tests.alice();
  visible text[] := '{}';
  writable text[] := '{}';
begin
  assert auth.uid() = alice, 'authenticated as alice';

  for r in select table_name from before_counts loop
    begin
      execute format('select count(*) from public.%I where user_id is distinct from $1', r.table_name) into n using alice;
      if n > 0 then visible := visible || r.table_name; end if;
    exception when insufficient_privilege then
      null; -- no SELECT privilege at all is also isolation
    end;

    n := tests.affected_rows(format('update public.%I set user_id = user_id where user_id is distinct from %L', r.table_name, alice));
    if n > 0 then writable := writable || (r.table_name || ':update'); end if;
    n := tests.affected_rows(format('delete from public.%I where user_id is distinct from %L', r.table_name, alice));
    if n > 0 then writable := writable || (r.table_name || ':delete'); end if;
  end loop;

  assert cardinality(visible) = 0, format('Alice can SEE other users'' rows in: %s', visible);
  assert cardinality(writable) = 0, format('Alice can CHANGE other users'' rows in: %s', writable);

  -- targeted checks by primary key
  assert not exists (select 1 from public.tasks where title = 'Bob task'), 'bob task hidden';
  assert not exists (select 1 from public.document_chunks where content like '%secret bob%'), 'bob chunks hidden';
  assert (select count(*) from public.documents where search_vector @@ to_tsquery('simple', 'bob')) = 0, 'search does not leak';

  -- Alice sees her own bootstrap rows
  assert (select count(*) from public.profiles) = 1, 'only own profile visible';
  assert (select count(*) from public.notification_preferences) = 12, 'own notification prefs visible';

  -- cannot insert rows for Bob
  perform tests.assert_fails(format('insert into public.tasks (user_id, title) values (%L, %L)', tests.bob(), 'spoof'),
    '42501', 'insert task as bob');
  perform tests.assert_fails(format('insert into public.subjects (user_id, name) values (%L, %L)', tests.bob(), 'spoof'),
    '42501', 'insert subject as bob');
  perform tests.assert_fails(format('insert into public.flashcard_decks (user_id, title) values (%L, %L)', tests.bob(), 'spoof'),
    '42501', 'insert deck as bob');

end;
$$;

-- Alice references Bob's subject / task / deck by id → rejected by the ownership trigger.
select tests.reset_auth();
create temporary table bob_ids as
  select (select id from public.subjects where user_id = tests.bob() limit 1) as subject_id,
         (select id from public.tasks where user_id = tests.bob() limit 1) as task_id,
         (select id from public.flashcard_decks where user_id = tests.bob() limit 1) as deck_id,
         (select id from public.ai_conversations where user_id = tests.bob() limit 1) as conversation_id;
grant select on bob_ids to authenticated;
select tests.authenticate_as(tests.alice());

do $$
declare
  ids record;
  alice uuid := tests.alice();
  my_task uuid;
begin
  select * into ids from bob_ids;
  perform tests.assert_fails(format('insert into public.tasks (user_id, title, subject_id) values (%L, %L, %L)', alice, 't', ids.subject_id),
    '42501', 'task with foreign subject');
  perform tests.assert_fails(format('insert into public.task_subtasks (user_id, task_id, title) values (%L, %L, %L)', alice, ids.task_id, 's'),
    '42501', 'subtask on foreign task');
  perform tests.assert_fails(format('insert into public.flashcards (user_id, deck_id, front, back) values (%L, %L, %L, %L)', alice, ids.deck_id, 'f', 'b'),
    '42501', 'card in foreign deck');
  perform tests.assert_fails(format('insert into public.study_sessions (user_id, task_id, starts_at, ends_at, planned_minutes) values (%L, %L, now(), now() + interval ''1 hour'', 60)', alice, ids.task_id),
    '42501', 'session for foreign task');
  perform tests.assert_fails(format('insert into public.calendar_events (user_id, title, task_id, starts_at, ends_at) values (%L, %L, %L, now(), now() + interval ''1 hour'')', alice, 'e', ids.task_id),
    '42501', 'event linked to foreign task');

  insert into public.tasks (user_id, title) values (alice, 'Alice task') returning id into my_task;
  perform tests.assert_fails(format('update public.tasks set subject_id = %L where id = %L', ids.subject_id, my_task),
    '42501', 'move own task under foreign subject');
  perform tests.assert_fails(format('insert into public.task_dependencies (user_id, task_id, depends_on_task_id) values (%L, %L, %L)', alice, my_task, ids.task_id),
    '42501', 'dependency on foreign task');
  perform tests.assert_fails(format('update public.tasks set user_id = %L where id = %L', tests.bob(), my_task),
    '42501', 'hand own task to bob');
end;
$$;

select tests.reset_auth();

-- Bob's rows are untouched
do $$
declare r record; n bigint;
begin
  for r in select table_name, before_counts.n as expected from before_counts loop
    execute format('select count(*) from public.%I where user_id is distinct from %L', r.table_name, tests.alice()) into n;
    assert n = r.expected, format('%s: other users'' row count changed from %s to %s', r.table_name, r.expected, n);
  end loop;
end;
$$;

rollback;
