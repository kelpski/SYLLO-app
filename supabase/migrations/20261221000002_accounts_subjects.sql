-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0002 · Accounts, preferences, terms, subjects, folders, consent,
--                feedback, audit log
-- ─────────────────────────────────────────────────────────────────────────────

-- ── profiles (1:1 with auth.users, created by handle_new_user) ──────────────
create table public.profiles (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  preferred_name          text check (preferred_name is null or char_length(preferred_name) between 1 and 80),
  country                 text not null default 'LV' check (country ~ '^[A-Z]{2}$'),
  grade_level             smallint check (grade_level between 1 and 12),
  school_name             text check (school_name is null or char_length(school_name) <= 160),
  timezone                text not null default 'Europe/Riga' check (public.is_valid_timezone(timezone)),
  locale                  public.locale not null default 'lv',
  grading_system          public.grading_system not null default 'lv_10',
  avatar_path             text,
  birth_year              smallint check (birth_year between 1900 and 2100),
  onboarding_step         smallint not null default 0 check (onboarding_step between 0 and 32),
  onboarding_completed_at timestamptz,
  is_demo                 boolean not null default false,
  deleted_requested_at    timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  version                 integer not null default 1,
  constraint profiles_avatar_path_owner check (avatar_path is null or avatar_path like user_id::text || '/%')
);

comment on table public.profiles is 'Student profile, one row per auth user. Created automatically by handle_new_user().';
comment on column public.profiles.birth_year is 'Optional, used only for age gating (13+) and age-appropriate defaults.';
comment on column public.profiles.is_demo is 'Development demo account flag. Only privileged roles can set it.';
comment on column public.profiles.deleted_requested_at is 'Set when the student requests account deletion; the server completes deletion.';

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_row();

-- Clients may not flip server-controlled profile columns.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_privileged() then
    if tg_op = 'INSERT' then
      new.is_demo := false;
    else
      new.is_demo := old.is_demo;
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect before insert or update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ── user_preferences (1:1) ──────────────────────────────────────────────────
create table public.user_preferences (
  user_id                    uuid primary key references auth.users (id) on delete cascade,
  -- appearance
  theme                      public.theme_preference not null default 'system',
  reduced_motion             boolean not null default false,
  date_format                text not null default 'dd.MM.yyyy'
                               check (date_format in ('dd.MM.yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy')),
  time_format                public.time_format not null default '24h',
  week_start                 smallint not null default 1 check (week_start between 1 and 7),
  -- study planning
  preferred_study_periods    public.study_time_preference[] not null default '{afternoon,evening}',
  session_length_minutes     smallint not null default 45 check (session_length_minutes between 10 and 240),
  break_length_minutes       smallint not null default 10 check (break_length_minutes between 0 and 60),
  max_daily_study_minutes    smallint not null default 180 check (max_daily_study_minutes between 0 and 960),
  free_days                  smallint[] not null default '{}' check (free_days <@ '{1,2,3,4,5,6,7}'::smallint[]),
  latest_finish_time         time not null default '21:30',
  hardest_subject_ids        uuid[] not null default '{}',
  test_prep_lead_days        smallint not null default 5 check (test_prep_lead_days between 0 and 60),
  task_order_preference      public.task_order_preference not null default 'mixed',
  buffer_minutes             smallint not null default 15 check (buffer_minutes between 0 and 240),
  weekend_available          boolean not null default true,
  weekend_max_study_minutes  smallint not null default 120 check (weekend_max_study_minutes between 0 and 960),
  auto_reschedule            boolean not null default false,
  -- dashboard + notifications timing
  dashboard_layout           jsonb not null default '{}'::jsonb check (jsonb_typeof(dashboard_layout) = 'object'),
  morning_briefing_time      time not null default '07:15',
  evening_summary_time       time not null default '20:30',
  quiet_hours_enabled        boolean not null default true,
  quiet_hours_start          time not null default '22:00',
  quiet_hours_end            time not null default '07:00',
  -- AI & privacy
  ai_enabled                 boolean not null default true,
  allow_ai_grades_context    boolean not null default false,
  retain_import_uploads      boolean not null default false,
  hide_sensitive_widgets     boolean not null default false,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  version                    integer not null default 1
);

comment on table public.user_preferences is 'Per-student settings: appearance, study planning, notification timing, AI and privacy.';
comment on column public.user_preferences.week_start is 'ISO weekday the week starts on (1 = Monday … 7 = Sunday).';
comment on column public.user_preferences.free_days is 'ISO weekdays (1–7) on which the planner never schedules study sessions.';
comment on column public.user_preferences.allow_ai_grades_context is 'If false, grades are never included in AI prompts.';
comment on column public.user_preferences.retain_import_uploads is 'If false, Smart Import originals are deleted after review.';
comment on column public.user_preferences.hide_sensitive_widgets is 'Lock-screen/widget privacy: hide grades and task titles.';

create trigger user_preferences_touch before update on public.user_preferences
  for each row execute function public.touch_row();

-- ── notification_preferences (one row per category) ─────────────────────────
create table public.notification_preferences (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  category             public.notification_category not null,
  enabled              boolean not null default true,
  lead_minutes         integer check (lead_minutes between 0 and 43200),
  channel_push         boolean not null default true,
  channel_email        boolean not null default false,
  respect_quiet_hours  boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1,
  constraint notification_preferences_user_category_key unique (user_id, category)
);

comment on column public.notification_preferences.lead_minutes is 'How long before the event the reminder fires (null = category default).';

create trigger notification_preferences_touch before update on public.notification_preferences
  for each row execute function public.touch_row();

-- ── academic_terms ──────────────────────────────────────────────────────────
create table public.academic_terms (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  starts_on   date not null,
  ends_on     date not null,
  is_current  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint academic_terms_range check (ends_on >= starts_on)
);

create unique index academic_terms_one_current on public.academic_terms (user_id) where is_current;
create index academic_terms_user_range on public.academic_terms (user_id, starts_on);

create trigger academic_terms_touch before update on public.academic_terms
  for each row execute function public.touch_row();

-- ── subjects ────────────────────────────────────────────────────────────────
create table public.subjects (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  term_id            uuid references public.academic_terms (id) on delete set null,
  name               text not null check (char_length(name) between 1 and 80),
  short_name         text check (short_name is null or char_length(short_name) <= 12),
  color              text not null default '#5B6CFF' check (public.is_hex_color(color)),
  icon               text check (icon is null or char_length(icon) <= 40),
  teacher_name       text check (teacher_name is null or char_length(teacher_name) <= 120),
  room               text check (room is null or char_length(room) <= 40),
  grading_system     public.grading_system not null default 'lv_10',
  target_grade       numeric(6, 2),
  difficulty         smallint check (difficulty between 1 and 5),
  sort_order         integer not null default 0,
  external_provider  public.school_provider,
  external_id        text,
  archived_at        timestamptz,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  version            integer not null default 1,
  constraint subjects_external_key unique (user_id, external_provider, external_id)
);

comment on column public.subjects.difficulty is 'Student-perceived difficulty 1 (easy) – 5 (hard); feeds the priority engine.';

create unique index subjects_user_name_active on public.subjects (user_id, lower(name)) where deleted_at is null;
create index subjects_user_order on public.subjects (user_id, sort_order) where deleted_at is null;
create index subjects_term on public.subjects (term_id);

create trigger subjects_touch before update on public.subjects
  for each row execute function public.touch_row();
create trigger subjects_same_owner before insert or update on public.subjects
  for each row execute function public.enforce_same_owner('term_id', 'academic_terms');

-- ── folders (document library) ──────────────────────────────────────────────
create table public.folders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  parent_id   uuid references public.folders (id) on delete cascade,
  subject_id  uuid references public.subjects (id) on delete set null,
  name        text not null check (char_length(name) between 1 and 120),
  color       text check (color is null or public.is_hex_color(color)),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint folders_not_self_parent check (parent_id is null or parent_id <> id)
);

create index folders_user_parent on public.folders (user_id, parent_id);
create index folders_subject on public.folders (subject_id);

create trigger folders_touch before update on public.folders
  for each row execute function public.touch_row();
create trigger folders_same_owner before insert or update on public.folders
  for each row execute function public.enforce_same_owner('parent_id', 'folders', 'subject_id', 'subjects');

-- ── consent_records (append-only) ───────────────────────────────────────────
create table public.consent_records (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  consent_type    public.consent_type not null,
  granted         boolean not null,
  policy_version  text not null check (char_length(policy_version) between 1 and 40),
  source          text not null default 'web' check (source in ('web', 'mobile', 'onboarding', 'settings', 'server')),
  created_at      timestamptz not null default now()
);

comment on table public.consent_records is 'Append-only consent ledger. Withdrawal is a new row with granted = false. No IP addresses are stored.';

create index consent_records_user_type on public.consent_records (user_id, consent_type, created_at desc);

-- ── feedback ────────────────────────────────────────────────────────────────
create table public.feedback (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  kind           public.feedback_kind not null default 'other',
  message        text not null check (char_length(message) between 1 and 5000),
  rating         smallint check (rating between 1 and 5),
  context        jsonb not null default '{}'::jsonb,
  ai_message_id  uuid,
  status         text not null default 'new' check (status in ('new', 'triaged', 'closed')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1
);

create index feedback_user on public.feedback (user_id, created_at desc);

create trigger feedback_touch before update on public.feedback
  for each row execute function public.touch_row();

-- ── audit_logs (service role writes only) ───────────────────────────────────
create table public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users (id) on delete set null,
  actor        public.change_actor not null default 'system',
  action       text not null check (char_length(action) between 1 and 120),
  entity_type  text,
  entity_id    uuid,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

comment on table public.audit_logs is 'Security-relevant events (sign-in changes, deletions, billing, AI tool execution). Written only by privileged roles. Never store secrets or message content here.';

create index audit_logs_user on public.audit_logs (user_id, created_at desc);
create index audit_logs_action on public.audit_logs (action, created_at desc);
