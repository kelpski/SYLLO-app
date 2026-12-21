-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0004 · Calendar, timetable, availability, study planning, backpack
-- ─────────────────────────────────────────────────────────────────────────────

-- ── calendar_connections (Google / Microsoft / ICS / device) ────────────────
create table public.calendar_connections (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  provider             public.calendar_provider not null,
  status               public.connection_status not null default 'pending',
  display_name         text check (display_name is null or char_length(display_name) <= 120),
  external_account_id  text,
  scopes               text[] not null default '{}',
  sync_direction       text not null default 'import' check (sync_direction in ('import', 'export', 'two_way')),
  selected_calendars   jsonb not null default '[]'::jsonb,
  credentials_ref      text,
  sync_cursor          text,
  last_synced_at       timestamptz,
  last_error           text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1,
  constraint calendar_connections_account_key unique (user_id, provider, external_account_id)
);

comment on column public.calendar_connections.credentials_ref is 'Opaque reference to encrypted OAuth tokens / secret ICS URL held server-side (e.g. Supabase Vault secret id). Never a raw token.';

create index calendar_connections_user on public.calendar_connections (user_id);

create trigger calendar_connections_touch before update on public.calendar_connections
  for each row execute function public.touch_row();

-- ── recurring_events (series definitions; expanded by clients/planner) ──────
create table public.recurring_events (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  subject_id        uuid references public.subjects (id) on delete set null,
  event_type        public.event_type not null default 'custom',
  title             text not null check (char_length(title) between 1 and 300),
  description       text,
  location          text check (location is null or char_length(location) <= 200),
  rrule             text not null check (char_length(rrule) between 6 and 500),
  starts_on         date not null,
  start_time        time not null,
  duration_minutes  integer not null check (duration_minutes between 1 and 1440),
  until_date        date,
  excluded_dates    date[] not null default '{}',
  timezone          text not null default 'Europe/Riga' check (public.is_valid_timezone(timezone)),
  is_fixed          boolean not null default true,
  is_protected      boolean not null default false,
  color             text check (color is null or public.is_hex_color(color)),
  reminder_minutes  integer[] not null default '{}',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1,
  constraint recurring_events_until check (until_date is null or until_date >= starts_on)
);

comment on table public.recurring_events is 'Recurring personal commitments (RFC 5545 RRULE in local wall-clock time + IANA timezone, DST-safe). Overrides/cancellations of single occurrences are calendar_events rows with recurring_event_id + recurrence_id.';

create index recurring_events_user on public.recurring_events (user_id, starts_on);

create trigger recurring_events_touch before update on public.recurring_events
  for each row execute function public.touch_row();
create trigger recurring_events_same_owner before insert or update on public.recurring_events
  for each row execute function public.enforce_same_owner('subject_id', 'subjects');

-- ── calendar_events ─────────────────────────────────────────────────────────
create table public.calendar_events (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  connection_id         uuid references public.calendar_connections (id) on delete cascade,
  recurring_event_id    uuid references public.recurring_events (id) on delete cascade,
  recurrence_id         timestamptz,
  subject_id            uuid references public.subjects (id) on delete set null,
  task_id               uuid references public.tasks (id) on delete set null,
  event_type            public.event_type not null default 'custom',
  title                 text not null check (char_length(title) between 1 and 300),
  description           text,
  location              text check (location is null or char_length(location) <= 200),
  all_day               boolean not null default false,
  starts_at             timestamptz,
  ends_at               timestamptz,
  start_date            date,
  end_date              date,
  timezone              text not null default 'Europe/Riga' check (public.is_valid_timezone(timezone)),
  rrule                 text check (rrule is null or char_length(rrule) <= 500),
  is_fixed              boolean not null default true,
  is_protected          boolean not null default false,
  is_cancelled          boolean not null default false,
  owner                 public.calendar_event_owner not null default 'syllo',
  external_calendar_id  text,
  external_event_id     text,
  external_etag         text,
  color                 text check (color is null or public.is_hex_color(color)),
  reminder_minutes      integer[] not null default '{}',
  deleted_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  version               integer not null default 1,
  constraint calendar_events_timing check (
    (all_day and start_date is not null and end_date is not null and end_date >= start_date
       and starts_at is null and ends_at is null)
    or
    (not all_day and starts_at is not null and ends_at is not null and ends_at > starts_at)
  ),
  constraint calendar_events_external_owner check (
    owner = 'syllo' or (connection_id is not null and external_event_id is not null)
  ),
  constraint calendar_events_external_key unique (connection_id, external_calendar_id, external_event_id),
  constraint calendar_events_occurrence_key unique (recurring_event_id, recurrence_id)
);

comment on column public.calendar_events.end_date is 'Inclusive last day for all-day events.';
comment on column public.calendar_events.rrule is 'Recurrence rule mirrored verbatim from an external calendar (informational). Syllo-owned series live in recurring_events.';
comment on column public.calendar_events.is_fixed is 'Fixed events are never moved by the planner.';
comment on column public.calendar_events.is_protected is 'Protected time (e.g. sleep, family) — the planner must not schedule over it.';
comment on column public.calendar_events.owner is 'syllo = created in Syllo; external = mirrored from a connected calendar (read-only in Syllo).';

create index calendar_events_user_range on public.calendar_events (user_id, starts_at, ends_at) where deleted_at is null;
create index calendar_events_user_days on public.calendar_events (user_id, start_date, end_date) where deleted_at is null and all_day;
create index calendar_events_task on public.calendar_events (task_id);
create index calendar_events_subject on public.calendar_events (subject_id);
create index calendar_events_connection on public.calendar_events (connection_id);
create index calendar_events_recurring on public.calendar_events (recurring_event_id);
create index calendar_events_deleted on public.calendar_events (deleted_at) where deleted_at is not null;

create trigger calendar_events_touch before update on public.calendar_events
  for each row execute function public.touch_row();
create trigger calendar_events_same_owner before insert or update on public.calendar_events
  for each row execute function public.enforce_same_owner(
    'connection_id', 'calendar_connections', 'recurring_event_id', 'recurring_events',
    'subject_id', 'subjects', 'task_id', 'tasks');

-- ── school_lessons (weekly timetable) ───────────────────────────────────────
create table public.school_lessons (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  subject_id          uuid references public.subjects (id) on delete cascade,
  term_id             uuid references public.academic_terms (id) on delete set null,
  weekday             smallint not null check (weekday between 1 and 7),
  lesson_number       smallint check (lesson_number between 0 and 15),
  start_time          time not null,
  end_time            time not null,
  week_parity         text not null default 'all' check (week_parity in ('all', 'odd', 'even')),
  room                text check (room is null or char_length(room) <= 40),
  teacher_name        text check (teacher_name is null or char_length(teacher_name) <= 120),
  title               text check (title is null or char_length(title) <= 120),
  valid_from          date,
  valid_until         date,
  source              public.task_source not null default 'manual',
  source_external_id  text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  version             integer not null default 1,
  constraint school_lessons_times check (end_time > start_time),
  constraint school_lessons_validity check (valid_until is null or valid_from is null or valid_until >= valid_from),
  constraint school_lessons_source_key unique (user_id, source, source_external_id)
);

comment on table public.school_lessons is 'Recurring weekly timetable in the student''s local time (ISO weekday 1 = Monday).';

create index school_lessons_user_day on public.school_lessons (user_id, weekday, start_time);
create index school_lessons_subject on public.school_lessons (subject_id);

create trigger school_lessons_touch before update on public.school_lessons
  for each row execute function public.touch_row();
create trigger school_lessons_same_owner before insert or update on public.school_lessons
  for each row execute function public.enforce_same_owner('subject_id', 'subjects', 'term_id', 'academic_terms');

-- ── availability_rules ──────────────────────────────────────────────────────
create table public.availability_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        public.availability_kind not null default 'available',
  weekday     smallint not null check (weekday between 1 and 7),
  start_time  time not null,
  end_time    time not null,
  label       text check (label is null or char_length(label) <= 80),
  valid_from  date,
  valid_until date,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint availability_rules_times check (end_time <> start_time)
);

comment on column public.availability_rules.end_time is 'May be earlier than start_time for windows crossing midnight (e.g. sleep 22:30–07:00).';

create index availability_rules_user_day on public.availability_rules (user_id, weekday) where is_active;

create trigger availability_rules_touch before update on public.availability_rules
  for each row execute function public.touch_row();

-- ── study_plans + versions ──────────────────────────────────────────────────
create table public.study_plans (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  assessment_id  uuid references public.assessments (id) on delete set null,
  task_id        uuid references public.tasks (id) on delete set null,
  subject_id     uuid references public.subjects (id) on delete set null,
  title          text not null check (char_length(title) between 1 and 200),
  status         public.study_plan_status not null default 'draft',
  starts_on      date,
  ends_on        date,
  settings       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1,
  constraint study_plans_range check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create index study_plans_user on public.study_plans (user_id, status);
create index study_plans_assessment on public.study_plans (assessment_id);
create index study_plans_task on public.study_plans (task_id);
create index study_plans_subject on public.study_plans (subject_id);

create trigger study_plans_touch before update on public.study_plans
  for each row execute function public.touch_row();
create trigger study_plans_same_owner before insert or update on public.study_plans
  for each row execute function public.enforce_same_owner(
    'assessment_id', 'assessments', 'task_id', 'tasks', 'subject_id', 'subjects');

create table public.study_plan_versions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  plan_id         uuid not null references public.study_plans (id) on delete cascade,
  version_number  integer not null check (version_number >= 1),
  generated_by    public.content_origin not null default 'manual',
  engine_version  text,
  input_snapshot  jsonb not null default '{}'::jsonb,
  proposal        jsonb not null default '{}'::jsonb,
  explanation     jsonb,
  accepted_at     timestamptz,
  superseded_at   timestamptz,
  created_at      timestamptz not null default now(),
  constraint study_plan_versions_number unique (plan_id, version_number)
);

comment on table public.study_plan_versions is 'Immutable snapshots of planner proposals so reschedules can be explained, accepted and undone.';

create index study_plan_versions_user on public.study_plan_versions (user_id);

create trigger study_plan_versions_same_owner before insert or update on public.study_plan_versions
  for each row execute function public.enforce_same_owner('plan_id', 'study_plans');

-- ── study_sessions ──────────────────────────────────────────────────────────
create table public.study_sessions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  task_id          uuid references public.tasks (id) on delete cascade,
  subject_id       uuid references public.subjects (id) on delete set null,
  assessment_id    uuid references public.assessments (id) on delete set null,
  plan_version_id  uuid references public.study_plan_versions (id) on delete set null,
  title            text check (title is null or char_length(title) <= 200),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  status           public.study_session_status not null default 'planned',
  is_locked        boolean not null default false,
  is_flexible      boolean not null default true,
  planned_minutes  integer not null check (planned_minutes between 1 and 1440),
  actual_minutes   integer check (actual_minutes between 0 and 1440),
  progress_delta   smallint check (progress_delta between -100 and 100),
  notes            text,
  started_at       timestamptz,
  completed_at     timestamptz,
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          integer not null default 1,
  constraint study_sessions_range check (ends_at > starts_at)
);

comment on column public.study_sessions.is_locked is 'Locked sessions are never moved by automatic rescheduling.';
comment on column public.study_sessions.progress_delta is 'Change in task progress_percent attributed to this session.';

create index study_sessions_user_range on public.study_sessions (user_id, starts_at, ends_at) where deleted_at is null;
create index study_sessions_user_status on public.study_sessions (user_id, status) where deleted_at is null;
create index study_sessions_task on public.study_sessions (task_id);
create index study_sessions_subject on public.study_sessions (subject_id);
create index study_sessions_assessment on public.study_sessions (assessment_id);
create index study_sessions_plan_version on public.study_sessions (plan_version_id);
create index study_sessions_deleted on public.study_sessions (deleted_at) where deleted_at is not null;

create trigger study_sessions_touch before update on public.study_sessions
  for each row execute function public.touch_row();
create trigger study_sessions_same_owner before insert or update on public.study_sessions
  for each row execute function public.enforce_same_owner(
    'task_id', 'tasks', 'subject_id', 'subjects', 'assessment_id', 'assessments',
    'plan_version_id', 'study_plan_versions');

create or replace function public.study_sessions_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'in_progress' then
    new.started_at := coalesce(new.started_at, now());
  elsif new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
  end if;
  if new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

create trigger study_sessions_before_write before insert or update on public.study_sessions
  for each row execute function public.study_sessions_before_write();

-- ── packing_items (smart backpack) ──────────────────────────────────────────
create table public.packing_items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete cascade,
  label        text not null check (char_length(label) between 1 and 120),
  weekdays     smallint[] not null default '{}' check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  for_date     date,
  is_packed    boolean not null default false,
  packed_on    date,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  version      integer not null default 1
);

comment on table public.packing_items is 'Backpack checklist. subject_id items appear on days with that subject''s lessons; weekdays/for_date add fixed items.';

create index packing_items_user on public.packing_items (user_id, sort_order);
create index packing_items_subject on public.packing_items (subject_id);

create trigger packing_items_touch before update on public.packing_items
  for each row execute function public.touch_row();
create trigger packing_items_same_owner before insert or update on public.packing_items
  for each row execute function public.enforce_same_owner('subject_id', 'subjects');
