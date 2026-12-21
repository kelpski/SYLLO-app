-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0008 · New-user bootstrap, Row Level Security, table privileges
--
-- RLS model: every table has RLS enabled. Client roles get only the policies
-- (and table privileges) listed below, all of the form
--     user_id = (select auth.uid())
-- The `(select …)` wrapper lets Postgres evaluate auth.uid() once per statement
-- instead of once per row. `service_role` bypasses RLS (server code only).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── handle_new_user: bootstrap rows for every new auth user ─────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text;
  v_locale public.locale := 'lv';
  v_timezone text := 'Europe/Riga';
  v_birth_year smallint;
begin
  v_name := nullif(btrim(coalesce(meta ->> 'preferred_name', meta ->> 'full_name', meta ->> 'name', '')), '');
  if v_name is not null then
    v_name := left(regexp_replace(v_name, '\s+', ' ', 'g'), 80);
  end if;

  if (meta ->> 'locale') in ('lv', 'en') then
    v_locale := (meta ->> 'locale')::public.locale;
  end if;

  if public.is_valid_timezone(meta ->> 'timezone') then
    v_timezone := meta ->> 'timezone';
  end if;

  if (meta ->> 'birth_year') ~ '^\d{4}$' and (meta ->> 'birth_year')::int between 1900 and 2100 then
    v_birth_year := (meta ->> 'birth_year')::smallint;
  end if;

  insert into public.profiles (user_id, preferred_name, locale, timezone, birth_year)
  values (new.id, v_name, v_locale, v_timezone, v_birth_year)
  on conflict (user_id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.notification_preferences (user_id, category, enabled, lead_minutes, channel_email)
  select new.id,
         c.category,
         true,
         case c.category
           when 'upcoming_lesson' then 5
           when 'homework_deadline' then 1440
           when 'assessment_reminder' then 4320
           when 'study_session_reminder' then 10
           else null
         end,
         c.category = 'weekly_report'
  from unnest(enum_range(null::public.notification_category)) as c(category)
  on conflict (user_id, category) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'AFTER INSERT on auth.users: creates profiles, user_preferences and one notification_preferences row per category. Reads preferred_name/full_name/name, locale, timezone, birth_year from raw_user_meta_data defensively.';

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── RLS + privileges ────────────────────────────────────────────────────────
do $$
declare
  rec record;
  verb text;
  policy_verbs text[];
  -- table → allowed client verbs for the `authenticated` role.
  --   full CRUD ............ student-managed data
  --   select/insert/update . profiles, user_preferences (removed only with the account)
  --   select/update/delete . notifications (server-created; client marks read/dismisses)
  --   select/delete ........ ai_messages, calendar/school connections (server-written)
  --   select/insert ........ consent_records, feedback (append-only)
  --   select ............... history, AI logs/usage, sync/audit logs, billing state
  --   []  .................. billing_events (service role only)
  access jsonb := '{
    "academic_terms": ["select","insert","update","delete"],
    "subjects": ["select","insert","update","delete"],
    "folders": ["select","insert","update","delete"],
    "assessments": ["select","insert","update","delete"],
    "tasks": ["select","insert","update","delete"],
    "task_subtasks": ["select","insert","update","delete"],
    "task_dependencies": ["select","insert","update","delete"],
    "task_attachments": ["select","insert","update","delete"],
    "task_sources": ["select","insert","update","delete"],
    "calendar_events": ["select","insert","update","delete"],
    "recurring_events": ["select","insert","update","delete"],
    "school_lessons": ["select","insert","update","delete"],
    "availability_rules": ["select","insert","update","delete"],
    "study_plans": ["select","insert","update","delete"],
    "study_plan_versions": ["select","insert","update","delete"],
    "study_sessions": ["select","insert","update","delete"],
    "packing_items": ["select","insert","update","delete"],
    "grade_weights": ["select","insert","update","delete"],
    "grades": ["select","insert","update","delete"],
    "academic_goals": ["select","insert","update","delete"],
    "documents": ["select","insert","update","delete"],
    "document_chunks": ["select","insert","update","delete"],
    "flashcard_decks": ["select","insert","update","delete"],
    "flashcards": ["select","insert","update","delete"],
    "flashcard_reviews": ["select","insert","update","delete"],
    "quizzes": ["select","insert","update","delete"],
    "quiz_questions": ["select","insert","update","delete"],
    "quiz_attempts": ["select","insert","update","delete"],
    "quiz_answers": ["select","insert","update","delete"],
    "ai_conversations": ["select","insert","update","delete"],
    "import_batches": ["select","insert","update","delete"],
    "import_candidates": ["select","insert","update","delete"],
    "notification_preferences": ["select","insert","update","delete"],
    "device_tokens": ["select","insert","update","delete"],
    "profiles": ["select","insert","update"],
    "user_preferences": ["select","insert","update"],
    "notifications": ["select","update","delete"],
    "ai_messages": ["select","delete"],
    "calendar_connections": ["select","delete"],
    "school_connections": ["select","delete"],
    "consent_records": ["select","insert"],
    "feedback": ["select","insert"],
    "task_history": ["select"],
    "ai_action_logs": ["select"],
    "ai_usage": ["select"],
    "sync_logs": ["select"],
    "audit_logs": ["select"],
    "subscriptions": ["select"],
    "subscription_entitlements": ["select"],
    "billing_events": []
  }'::jsonb;
begin
  -- Every public table must be classified, so a new table can never ship without RLS review.
  for rec in select tablename from pg_tables where schemaname = 'public' loop
    if not access ? rec.tablename then
      raise exception 'RLS access matrix is missing table public.%', rec.tablename;
    end if;
  end loop;

  for rec in select key as tablename, value as verbs from jsonb_each(access) loop
    execute format('alter table public.%I enable row level security', rec.tablename);

    -- privileges: clients get exactly the allowed verbs; anon gets nothing
    execute format('revoke all on table public.%I from public, anon, authenticated', rec.tablename);
    execute format('grant all on table public.%I to service_role', rec.tablename);

    select coalesce(array_agg(v), '{}') into policy_verbs from jsonb_array_elements_text(rec.verbs) as v;
    if cardinality(policy_verbs) > 0 then
      execute format('grant %s on table public.%I to authenticated', array_to_string(policy_verbs, ', '), rec.tablename);
    end if;

    -- clients may omit user_id on insert; RLS still checks it equals auth.uid()
    if 'insert' = any(policy_verbs) then
      execute format('alter table public.%I alter column user_id set default auth.uid()', rec.tablename);
    end if;

    foreach verb in array policy_verbs loop
      if verb = 'select' or verb = 'delete' then
        execute format(
          'create policy %I on public.%I for %s to authenticated using (user_id = (select auth.uid()))',
          rec.tablename || '_owner_' || verb, rec.tablename, verb);
      elsif verb = 'insert' then
        execute format(
          'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))',
          rec.tablename || '_owner_insert', rec.tablename);
      elsif verb = 'update' then
        execute format(
          'create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
          rec.tablename || '_owner_update', rec.tablename);
      end if;
    end loop;
  end loop;
end;
$$;

-- Function privileges: server-only helpers are not callable by clients.
revoke execute on function public.increment_ai_usage(uuid, public.ai_usage_kind, date, integer, bigint, bigint) from anon, authenticated;
grant execute on function public.increment_ai_usage(uuid, public.ai_usage_kind, date, integer, bigint, bigint) to service_role;
revoke execute on function public.has_entitlement(text) from public, anon;
grant execute on function public.has_entitlement(text) to authenticated, service_role;
