-- Task semantics: immutable teacher instructions, status bookkeeping, history, versions,
-- ownership of child rows, unique external ids and idempotency keys.
begin;

select tests.create_user(tests.alice(), 'alice@example.test');
select tests.create_user(tests.bob(), 'bob@example.test');
select tests.authenticate_as(tests.alice());

do $$
declare
  alice uuid := tests.alice();
  t public.tasks;
  t2 uuid;
  h public.task_history;
  sub uuid;
begin
  insert into public.subjects (user_id, name) values (alice, 'Matemātika') returning id into sub;

  insert into public.tasks (user_id, subject_id, title, original_instructions, due_date, source, source_external_id, idempotency_key)
  values (alice, sub, 'Uzdevumi 1–5', 'Atrisināt 1.–5. uzdevumu 12. lpp.', '2026-12-22', 'screenshot_import', 'shot-1', 'idem-0001-alice')
  returning * into t;
  assert t.version = 1 and t.status = 'todo' and t.progress_percent = 0, 'insert defaults';

  -- teacher instructions are immutable for clients
  perform tests.assert_fails(format('update public.tasks set original_instructions = ''AI rewrite'' where id = %L', t.id),
    '42501', 'rewrite original_instructions');
  perform tests.assert_fails(format('update public.tasks set original_instructions = null where id = %L', t.id),
    '42501', 'clear original_instructions');

  -- AI output goes to separate columns
  update public.tasks set ai_summary = 'Pieci vienādojumi', ai_suggested_steps = '["1. uzdevums","2. uzdevums"]' where id = t.id
  returning * into t;
  assert t.original_instructions = 'Atrisināt 1.–5. uzdevumu 12. lpp.', 'instructions preserved';
  assert t.version = 2, format('version bumped to 2, got %s', t.version);

  -- instructions can be set once when previously empty
  insert into public.tasks (user_id, title) values (alice, 'Bez instrukcijām') returning id into t2;
  update public.tasks set original_instructions = 'Pievienots vēlāk' where id = t2;
  perform tests.assert_fails(format('update public.tasks set original_instructions = ''Again'' where id = %L', t2),
    '42501', 'second write to original_instructions');

  -- completion bookkeeping
  update public.tasks set status = 'completed' where id = t.id returning * into t;
  assert t.completed_at is not null and t.progress_percent = 100, 'completed_at + progress set';
  update public.tasks set status = 'todo' where id = t.id returning * into t;
  assert t.completed_at is null and t.progress_percent = 0, 'reopen clears completion';
  update public.tasks set status = 'archived' where id = t.id returning * into t;
  assert t.archived_at is not null, 'archived_at set';
  update public.tasks set status = 'in_progress', progress_percent = 40 where id = t.id returning * into t;
  assert t.archived_at is null and t.progress_percent = 40, 'unarchive';

  perform tests.assert_fails(format('update public.tasks set progress_percent = 101 where id = %L', t.id), '23514', 'progress > 100');
  perform tests.assert_fails(format('update public.tasks set difficulty = 6 where id = %L', t.id), '23514', 'difficulty > 5');
  perform tests.assert_fails(format('update public.tasks set due_date = null, due_time = ''10:00'' where id = %L', t.id), '23514', 'due_time without date');

  -- history: created + diff of changed columns only
  select * into h from public.task_history where task_id = t.id and action = 'created';
  assert h.id is not null and h.actor = 'user', 'created history row';
  select * into h from public.task_history where task_id = t.id and action = 'completed';
  assert h.changed_fields @> '{status,completed_at,progress_percent}', format('completed diff: %s', h.changed_fields);
  assert h.old_values ->> 'status' = 'todo' and h.new_values ->> 'status' = 'completed', 'old/new values';
  assert not (h.changed_fields && '{updated_at,version}'), 'bookkeeping columns excluded from diff';
  assert (select count(*) from public.task_history where task_id = t.id) = 6,
    format('history rows: %s', (select count(*) from public.task_history where task_id = t.id));
  perform tests.assert_fails(format('delete from public.task_history where task_id = %L', t.id), '42501', 'history is read-only');

  -- soft delete logged as deleted
  update public.tasks set deleted_at = now() where id = t2;
  assert exists (select 1 from public.task_history where task_id = t2 and action = 'deleted'), 'soft delete logged';

  -- unique external id per (user, source) and idempotency key per user
  perform tests.assert_fails(format(
    'insert into public.tasks (user_id, title, source, source_external_id) values (%L, ''dup'', ''screenshot_import'', ''shot-1'')', alice),
    '23505', 'duplicate source_external_id');
  insert into public.tasks (user_id, title, source, source_external_id) values (alice, 'other source', 'eklase', 'shot-1');
  perform tests.assert_fails(format(
    'insert into public.tasks (user_id, title, idempotency_key) values (%L, ''retry'', ''idem-0001-alice'')', alice),
    '23505', 'duplicate idempotency key');
  insert into public.tasks (user_id, title, idempotency_key) values (alice, 'retry', 'idem-0001-alice')
    on conflict (user_id, idempotency_key) do nothing;
  insert into public.tasks (user_id, title) values (alice, 'manual 1'), (alice, 'manual 2');  -- null keys never collide

  -- subtasks: completed_at bookkeeping, and user_id must match the parent task
  insert into public.task_subtasks (user_id, task_id, title, is_completed) values (alice, t.id, 'Solis', true);
  assert (select completed_at is not null from public.task_subtasks where task_id = t.id), 'subtask completed_at';
  perform tests.assert_fails(format('insert into public.task_dependencies (user_id, task_id, depends_on_task_id) values (%L, %L, %L)', alice, t.id, t.id),
    '23514', 'task depends on itself');
end;
$$;

select tests.reset_auth();

-- Even privileged writers cannot create child rows whose owner differs from the parent's.
do $$
declare
  v_task uuid := (select id from public.tasks where user_id = tests.alice() and title = 'Uzdevumi 1–5');
begin
  perform tests.assert_fails(format('insert into public.task_subtasks (user_id, task_id, title) values (%L, %L, ''x'')', tests.bob(), v_task),
    '42501', 'subtask user_id mismatch');
  perform tests.assert_fails(format('insert into public.task_attachments (user_id, task_id, storage_path, file_name) values (%L, %L, %L, ''f'')',
    tests.bob(), v_task, tests.bob() || '/f'), '42501', 'attachment user_id mismatch');
  perform tests.assert_fails(format('insert into public.task_attachments (user_id, task_id, storage_path, file_name) values (%L, %L, %L, ''f'')',
    tests.alice(), v_task, tests.bob() || '/f'), '23514', 'attachment path outside owner prefix');
  perform tests.assert_fails(format('insert into public.task_subtasks (user_id, task_id, title) values (%L, gen_random_uuid(), ''x'')', tests.alice()),
    '23503', 'subtask on missing task');

  -- service role may correct original_instructions (e.g. re-import of a changed assignment)
  perform set_config('syllo.actor', 'import', true);
  update public.tasks set original_instructions = 'Labots skolotāja teksts' where id = v_task;
  assert (select h.actor from public.task_history h where h.task_id = v_task and 'original_instructions' = any(h.changed_fields)
          order by h.created_at desc limit 1) = 'import', 'actor attribution from syllo.actor';
end;
$$;

rollback;
