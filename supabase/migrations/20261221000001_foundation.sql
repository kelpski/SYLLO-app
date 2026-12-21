-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0001 · Foundation: extensions, enums, shared helper functions
--
-- Conventions used by every later migration:
--   * UUID primary keys (gen_random_uuid()).
--   * Every user-owned row carries `user_id uuid not null references auth.users`
--     (child tables too) so Row Level Security stays a single indexed predicate.
--   * `created_at` / `updated_at` are timestamptz (stored as UTC instants).
--   * `version` is bumped on every update (optimistic concurrency + sync).
--   * Date-only deadlines are `date`, never timestamptz.
--   * Enum values mirror packages/types/src/enums.ts 1:1. Never rename a value
--     without a migration and a matching change there.
-- ─────────────────────────────────────────────────────────────────────────────

-- Supabase keeps extensions in the `extensions` schema; mirror that on plain Postgres.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;  -- digest(), crypt() (gen_random_uuid is core)

-- ── Enums mirrored from packages/types/src/enums.ts ─────────────────────────
create type public.locale as enum ('en', 'lv');

create type public.task_type as enum (
  'homework', 'test', 'formative_assessment', 'summative_assessment', 'exam', 'presentation',
  'research_project', 'reading', 'revision', 'assignment', 'group_project', 'practical_work',
  'personal', 'custom'
);

create type public.task_status as enum ('todo', 'in_progress', 'completed', 'archived');

create type public.priority_level as enum ('critical', 'high', 'medium', 'low');

create type public.task_source as enum (
  'manual', 'natural_language', 'screenshot_import', 'text_import', 'pdf_import',
  'calendar_import', 'eklase', 'ai_assistant'
);

create type public.event_type as enum (
  'school_lesson', 'homework_session', 'test_preparation', 'personal_appointment',
  'sports_training', 'travel', 'break', 'sleep', 'work', 'deadline', 'custom'
);

create type public.study_session_status as enum ('planned', 'in_progress', 'completed', 'missed', 'skipped');

create type public.grading_system as enum ('lv_10', 'percentage', 'letter_af', 'pass_fail', 'custom');

create type public.theme_preference as enum ('system', 'light', 'dark');

create type public.study_time_preference as enum ('morning', 'afternoon', 'evening', 'night', 'flexible');

create type public.task_order_preference as enum ('hard_first', 'easy_first', 'mixed');

create type public.notification_category as enum (
  'morning_briefing', 'upcoming_lesson', 'homework_deadline', 'assessment_reminder',
  'study_session_reminder', 'schedule_conflict', 'missed_study_session',
  'new_imported_assignment', 'updated_assignment', 'preparation_recommendation',
  'evening_summary', 'weekly_report'
);

create type public.subscription_plan as enum ('free', 'pro');

create type public.subscription_status as enum (
  'active', 'trialing', 'past_due', 'in_grace_period', 'canceled', 'expired'
);

create type public.import_kind as enum ('screenshot', 'photo', 'pdf', 'text', 'timetable', 'ics', 'share');

create type public.import_batch_status as enum ('uploaded', 'processing', 'review', 'confirmed', 'cancelled', 'failed');

-- ── Database-level enums (recommended additions to packages/types) ──────────
create type public.time_format as enum ('24h', '12h');
create type public.calendar_event_owner as enum ('syllo', 'external');
create type public.calendar_provider as enum ('google', 'microsoft', 'apple', 'ics', 'device');
create type public.school_provider as enum ('eklase', 'mykoob', 'google_classroom', 'microsoft_teams', 'moodle');
create type public.connection_status as enum ('pending', 'active', 'requires_reauth', 'error', 'revoked');
create type public.sync_status as enum ('started', 'succeeded', 'partial', 'failed');
create type public.availability_kind as enum ('available', 'unavailable', 'preferred', 'sleep');
create type public.study_plan_status as enum ('draft', 'active', 'completed', 'archived');
create type public.goal_status as enum ('active', 'achieved', 'abandoned');
create type public.document_kind as enum ('pdf', 'image', 'text', 'note', 'link', 'other');
create type public.processing_status as enum ('pending', 'processing', 'ready', 'failed');
create type public.content_origin as enum ('manual', 'ai', 'import');
create type public.quiz_question_type as enum ('single_choice', 'multiple_choice', 'true_false', 'short_answer', 'open');
create type public.ai_message_role as enum ('system', 'user', 'assistant', 'tool');
create type public.ai_action_status as enum ('previewed', 'confirmed', 'executed', 'failed', 'undone');
create type public.ai_usage_kind as enum (
  'chat_message', 'import_extraction', 'nl_parse', 'summary', 'flashcard_generation',
  'quiz_generation', 'study_plan', 'embedding'
);
create type public.import_candidate_status as enum ('pending', 'confirmed', 'skipped', 'merged');
create type public.notification_status as enum ('scheduled', 'sent', 'failed', 'cancelled');
create type public.device_platform as enum ('ios', 'android', 'web');
create type public.billing_provider as enum ('stripe', 'revenuecat', 'manual');
create type public.billing_event_status as enum ('received', 'processed', 'failed', 'ignored');
create type public.consent_type as enum (
  'terms_of_service', 'privacy_policy', 'ai_processing', 'ai_grades_context',
  'marketing_emails', 'analytics', 'parental_consent'
);
create type public.feedback_kind as enum ('bug', 'idea', 'praise', 'ai_response', 'other');
create type public.task_history_action as enum ('created', 'updated', 'completed', 'reopened', 'archived', 'deleted', 'restored');
create type public.change_actor as enum ('user', 'ai', 'import', 'sync', 'system');

-- ── Helper functions ────────────────────────────────────────────────────────

-- True when the current statement runs with elevated privileges: the Supabase
-- service role (server code), the migration owner, or another non-client role.
-- Client requests run as `anon`/`authenticated` AND carry a JWT whose role claim
-- is anon/authenticated. Checking the claim too keeps this correct inside
-- SECURITY DEFINER functions, where current_user is the function owner.
create or replace function public.is_privileged()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user::text not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated')
$$;

comment on function public.is_privileged() is
  'False for client requests (role or JWT role claim anon/authenticated). Used by triggers that guard server-only columns.';

-- Validates an IANA timezone name (e.g. Europe/Riga). Declared immutable so it
-- can be used in CHECK constraints; the tz database only changes on upgrades.
create or replace function public.is_valid_timezone(tz text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if tz is null or length(tz) > 64 then
    return false;
  end if;
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end;
$$;

-- Validates a #RRGGBB colour.
create or replace function public.is_hex_color(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select value ~ '^#[0-9A-Fa-f]{6}$'
$$;

-- BEFORE UPDATE: maintain updated_at and bump the sync version.
create or replace function public.touch_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := old.created_at;
  new.updated_at := now();
  new.version := coalesce(old.version, 0) + 1;
  return new;
end;
$$;

comment on function public.touch_row() is
  'BEFORE UPDATE trigger: keeps created_at immutable, sets updated_at = now() and increments version.';

-- BEFORE INSERT/UPDATE: ensure every referenced user-owned parent row belongs to
-- the same user as the child. Arguments are pairs: (fk_column, parent_table)…
-- SECURITY DEFINER so the lookup sees the parent regardless of RLS — otherwise a
-- reference to another user's row would look "missing" instead of "foreign".
create or replace function public.enforce_same_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  i integer := 0;
  fk_value uuid;
  parent_owner uuid;
  row_json jsonb := to_jsonb(new);
  old_json jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id and not public.is_privileged() then
    raise exception 'user_id of % rows cannot be changed', tg_table_name
      using errcode = '42501';
  end if;

  while i < tg_nargs loop
    fk_value := nullif(row_json ->> tg_argv[i], '')::uuid;
    if fk_value is not null
       and (old_json is null
            or (old_json ->> tg_argv[i]) is distinct from (row_json ->> tg_argv[i])
            or new.user_id is distinct from (old_json ->> 'user_id')::uuid) then
      execute format('select user_id from public.%I where id = $1', tg_argv[i + 1])
        into parent_owner
        using fk_value;
      if parent_owner is null then
        raise exception '%.% references a missing % row', tg_table_name, tg_argv[i], tg_argv[i + 1]
          using errcode = '23503';
      end if;
      if parent_owner <> new.user_id then
        raise exception '%.% must reference a % row owned by the same user', tg_table_name, tg_argv[i], tg_argv[i + 1]
          using errcode = '42501';
      end if;
    end if;
    i := i + 2;
  end loop;
  return new;
end;
$$;

comment on function public.enforce_same_owner() is
  'Ownership guard: TG_ARGV pairs (fk_column, parent_table). Rejects child rows whose parent belongs to another user.';

revoke execute on function public.enforce_same_owner() from public;
