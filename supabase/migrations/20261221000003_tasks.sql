-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0003 · Assessments, tasks and task children
-- ─────────────────────────────────────────────────────────────────────────────

-- ── assessments (tests, exams, PD, ieskaites) ───────────────────────────────
create table public.assessments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  subject_id         uuid references public.subjects (id) on delete set null,
  term_id            uuid references public.academic_terms (id) on delete set null,
  title              text not null check (char_length(title) between 1 and 300),
  assessment_type    public.task_type not null default 'test',
  description        text,
  topics             text[] not null default '{}',
  scheduled_on       date,
  scheduled_time     time,
  weight             numeric(6, 3) check (weight is null or weight >= 0),
  max_score          numeric(8, 2) check (max_score is null or max_score > 0),
  source             public.task_source not null default 'manual',
  source_external_id text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer not null default 1,
  constraint assessments_source_key unique (user_id, source, source_external_id)
);

comment on column public.assessments.scheduled_on is 'Date-only assessment date, interpreted in the student''s timezone.';

create index assessments_user_date on public.assessments (user_id, scheduled_on);
create index assessments_subject on public.assessments (subject_id);

create trigger assessments_touch before update on public.assessments
  for each row execute function public.touch_row();
create trigger assessments_same_owner before insert or update on public.assessments
  for each row execute function public.enforce_same_owner('subject_id', 'subjects', 'term_id', 'academic_terms');

-- ── tasks ───────────────────────────────────────────────────────────────────
create table public.tasks (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  subject_id             uuid references public.subjects (id) on delete set null,
  assessment_id          uuid references public.assessments (id) on delete set null,
  recurrence_parent_id   uuid references public.tasks (id) on delete set null,
  title                  text not null check (char_length(title) between 1 and 300),
  description            text,
  original_instructions  text,
  ai_summary             text,
  ai_suggested_steps     jsonb check (ai_suggested_steps is null or jsonb_typeof(ai_suggested_steps) = 'array'),
  task_type              public.task_type not null default 'homework',
  custom_type_label      text check (custom_type_label is null or char_length(custom_type_label) <= 60),
  status                 public.task_status not null default 'todo',
  due_date               date,
  due_time               time,
  estimated_minutes      integer check (estimated_minutes between 0 and 10080),
  actual_minutes         integer check (actual_minutes between 0 and 100000),
  difficulty             smallint check (difficulty between 1 and 5),
  importance             smallint check (importance between 1 and 5),
  priority_level         public.priority_level,
  priority_score         numeric(7, 3),
  priority_explanation   jsonb,
  priority_computed_at   timestamptz,
  manual_priority        public.priority_level,
  progress_percent       smallint not null default 0 check (progress_percent between 0 and 100),
  completed_at           timestamptz,
  archived_at            timestamptz,
  source                 public.task_source not null default 'manual',
  source_external_id     text,
  notes                  text,
  tags                   text[] not null default '{}',
  reminder_settings      jsonb not null default '{}'::jsonb check (jsonb_typeof(reminder_settings) = 'object'),
  recurrence             jsonb,
  rrule                  text check (rrule is null or char_length(rrule) <= 500),
  locked_fields          text[] not null default '{}',
  idempotency_key        text check (idempotency_key is null or char_length(idempotency_key) between 8 and 200),
  deleted_at             timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  version                integer not null default 1,
  constraint tasks_due_time_needs_date check (due_time is null or due_date is not null),
  constraint tasks_custom_label check (task_type = 'custom' or custom_type_label is null),
  constraint tasks_source_external_key unique (user_id, source, source_external_id),
  constraint tasks_idempotency_key unique (user_id, idempotency_key)
);

comment on table public.tasks is 'Homework, assessments-to-prepare, reading and personal tasks.';
comment on column public.tasks.due_date is 'Date-only deadline in the student''s timezone. Never stored as an instant.';
comment on column public.tasks.due_time is 'Optional local time on due_date; null means "by the end of the school day".';
comment on column public.tasks.original_instructions is 'Teacher/source instructions verbatim. Immutable once set (only privileged roles may change it). AI output goes to ai_summary / ai_suggested_steps.';
comment on column public.tasks.priority_level is 'Computed by packages/planning-engine. manual_priority, when set, overrides it in the UI.';
comment on column public.tasks.locked_fields is 'Column names the student edited manually; import reconciliation must not overwrite them.';
comment on column public.tasks.idempotency_key is 'Client-generated key making offline/queued creates safe to retry.';

create index tasks_user_due on public.tasks (user_id, due_date) where deleted_at is null;
create index tasks_user_status on public.tasks (user_id, status, due_date) where deleted_at is null;
create index tasks_user_subject on public.tasks (user_id, subject_id) where deleted_at is null;
create index tasks_user_updated on public.tasks (user_id, updated_at);
create index tasks_assessment on public.tasks (assessment_id);
create index tasks_subject on public.tasks (subject_id);
create index tasks_recurrence_parent on public.tasks (recurrence_parent_id);
create index tasks_deleted on public.tasks (deleted_at) where deleted_at is not null;
create index tasks_tags on public.tasks using gin (tags);

create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_row();
create trigger tasks_same_owner before insert or update on public.tasks
  for each row execute function public.enforce_same_owner(
    'subject_id', 'subjects', 'assessment_id', 'assessments', 'recurrence_parent_id', 'tasks');

-- Keep status / completed_at / archived_at / progress consistent and protect the
-- teacher's original instructions.
create or replace function public.tasks_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and old.original_instructions is not null
     and new.original_instructions is distinct from old.original_instructions
     and not public.is_privileged() then
    raise exception 'original_instructions is immutable once set'
      using errcode = '42501', hint = 'Write AI output to ai_summary or ai_suggested_steps instead.';
  end if;

  if new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
    new.progress_percent := 100;
  elsif tg_op = 'UPDATE' and old.status = 'completed' and new.status <> 'completed' then
    new.completed_at := null;
    if new.progress_percent = 100 then
      new.progress_percent := 0;
    end if;
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;

  if new.status = 'archived' then
    new.archived_at := coalesce(new.archived_at, now());
  else
    new.archived_at := null;
  end if;

  new.tags := coalesce(new.tags, '{}');
  new.locked_fields := coalesce(new.locked_fields, '{}');
  return new;
end;
$$;

create trigger tasks_before_write before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

-- ── task_subtasks ───────────────────────────────────────────────────────────
create table public.task_subtasks (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  task_id            uuid not null references public.tasks (id) on delete cascade,
  title              text not null check (char_length(title) between 1 and 300),
  is_completed       boolean not null default false,
  completed_at       timestamptz,
  estimated_minutes  integer check (estimated_minutes between 0 and 10080),
  sort_order         integer not null default 0,
  origin             public.content_origin not null default 'manual',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer not null default 1
);

create index task_subtasks_task on public.task_subtasks (task_id, sort_order);
create index task_subtasks_user on public.task_subtasks (user_id);

create trigger task_subtasks_touch before update on public.task_subtasks
  for each row execute function public.touch_row();
create trigger task_subtasks_same_owner before insert or update on public.task_subtasks
  for each row execute function public.enforce_same_owner('task_id', 'tasks');

create or replace function public.subtasks_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_completed then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger task_subtasks_before_write before insert or update on public.task_subtasks
  for each row execute function public.subtasks_before_write();

-- ── task_dependencies ───────────────────────────────────────────────────────
create table public.task_dependencies (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  task_id             uuid not null references public.tasks (id) on delete cascade,
  depends_on_task_id  uuid not null references public.tasks (id) on delete cascade,
  created_at          timestamptz not null default now(),
  constraint task_dependencies_not_self check (task_id <> depends_on_task_id),
  constraint task_dependencies_unique unique (task_id, depends_on_task_id)
);

create index task_dependencies_user on public.task_dependencies (user_id);
create index task_dependencies_depends_on on public.task_dependencies (depends_on_task_id);

create trigger task_dependencies_same_owner before insert or update on public.task_dependencies
  for each row execute function public.enforce_same_owner('task_id', 'tasks', 'depends_on_task_id', 'tasks');

-- ── task_attachments ────────────────────────────────────────────────────────
create table public.task_attachments (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  task_id         uuid not null references public.tasks (id) on delete cascade,
  storage_bucket  text not null default 'attachments' check (storage_bucket in ('attachments', 'documents', 'imports')),
  storage_path    text not null,
  file_name       text not null check (char_length(file_name) between 1 and 255),
  mime_type       text,
  size_bytes      bigint check (size_bytes >= 0),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1,
  constraint task_attachments_path_owner check (storage_path like user_id::text || '/%')
);

create index task_attachments_task on public.task_attachments (task_id);
create index task_attachments_user on public.task_attachments (user_id);

create trigger task_attachments_touch before update on public.task_attachments
  for each row execute function public.touch_row();
create trigger task_attachments_same_owner before insert or update on public.task_attachments
  for each row execute function public.enforce_same_owner('task_id', 'tasks');

-- ── task_history (written by trigger only) ──────────────────────────────────
create table public.task_history (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  task_id         uuid not null references public.tasks (id) on delete cascade,
  action          public.task_history_action not null,
  actor           public.change_actor not null default 'user',
  changed_fields  text[] not null default '{}',
  old_values      jsonb not null default '{}'::jsonb,
  new_values      jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

comment on table public.task_history is 'Change log for tasks (diff of changed columns). Written by the tasks_log_history trigger; read-only for clients. Set the GUC syllo.actor (ai|import|sync|system) to attribute server-side changes.';

create index task_history_task on public.task_history (task_id, created_at desc);
create index task_history_user on public.task_history (user_id, created_at desc);

create or replace function public.tasks_log_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_json jsonb;
  new_json jsonb;
  key text;
  changed text[] := '{}';
  old_diff jsonb := '{}'::jsonb;
  new_diff jsonb := '{}'::jsonb;
  hist_action public.task_history_action;
  hist_actor public.change_actor;
  actor_setting text := nullif(current_setting('syllo.actor', true), '');
begin
  if actor_setting in ('user', 'ai', 'import', 'sync', 'system') then
    hist_actor := actor_setting::public.change_actor;
  elsif public.is_privileged() then
    hist_actor := 'system';
  else
    hist_actor := 'user';
  end if;

  if tg_op = 'INSERT' then
    insert into public.task_history (user_id, task_id, action, actor, changed_fields, new_values)
    values (new.user_id, new.id, 'created', hist_actor, '{}',
            jsonb_build_object('title', new.title, 'due_date', new.due_date, 'status', new.status, 'source', new.source));
    return new;
  end if;

  old_json := to_jsonb(old) - array['updated_at', 'version', 'priority_computed_at'];
  new_json := to_jsonb(new) - array['updated_at', 'version', 'priority_computed_at'];

  for key in select jsonb_object_keys(new_json) loop
    if (old_json -> key) is distinct from (new_json -> key) then
      changed := changed || key;
      old_diff := old_diff || jsonb_build_object(key, old_json -> key);
      new_diff := new_diff || jsonb_build_object(key, new_json -> key);
    end if;
  end loop;

  if cardinality(changed) = 0 then
    return new;
  end if;

  hist_action := case
    when old.deleted_at is null and new.deleted_at is not null then 'deleted'
    when old.deleted_at is not null and new.deleted_at is null then 'restored'
    when old.status <> 'completed' and new.status = 'completed' then 'completed'
    when old.status = 'completed' and new.status <> 'completed' and new.status <> 'archived' then 'reopened'
    when old.status <> 'archived' and new.status = 'archived' then 'archived'
    else 'updated'
  end;

  insert into public.task_history (user_id, task_id, action, actor, changed_fields, old_values, new_values)
  values (new.user_id, new.id, hist_action, hist_actor, changed, old_diff, new_diff);
  return new;
end;
$$;

revoke execute on function public.tasks_log_history() from public;

create trigger tasks_log_history after insert or update on public.tasks
  for each row execute function public.tasks_log_history();
