-- Schema-level invariants: every table classified, RLS everywhere, no anon access.
do $$
declare
  expected text[] := array[
    'profiles','user_preferences','academic_terms','subjects','tasks','task_subtasks','task_dependencies',
    'task_attachments','task_history','task_sources','calendar_events','calendar_connections','recurring_events',
    'school_lessons','study_sessions','study_plans','study_plan_versions','availability_rules','assessments',
    'grades','grade_weights','academic_goals','documents','document_chunks','folders','flashcard_decks',
    'flashcards','flashcard_reviews','quizzes','quiz_questions','quiz_attempts','quiz_answers',
    'ai_conversations','ai_messages','ai_action_logs','ai_usage','import_batches','import_candidates',
    'school_connections','sync_logs','notifications','notification_preferences','device_tokens',
    'packing_items','subscriptions','subscription_entitlements','consent_records','feedback','audit_logs',
    'billing_events','billing_customers'];
  t text;
  missing text[];
  no_rls text[];
  anon_grants int;
  bad_policies text[];
  no_user_id text[];
begin
  select array_agg(e) into missing from unnest(expected) e
   where to_regclass('public.' || e) is null;
  assert missing is null, format('missing tables: %s', missing);

  select array_agg(c.relname) into no_rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  assert no_rls is null, format('tables without RLS: %s', no_rls);

  select count(*) into anon_grants from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('anon', 'PUBLIC');
  assert anon_grants = 0, format('anon/PUBLIC has %s table grants', anon_grants);

  -- every policy is owner-scoped through (select auth.uid())
  select array_agg(policyname) into bad_policies from pg_policies
   where schemaname = 'public'
     and coalesce(qual, '') || coalesce(with_check, '') not like '%( SELECT auth.uid() AS uid)%';
  assert bad_policies is null, format('policies not using (select auth.uid()): %s', bad_policies);

  -- every policy targets authenticated only
  assert not exists (select 1 from pg_policies where schemaname = 'public' and roles <> '{authenticated}'),
    'a policy targets a role other than authenticated';

  -- every user-owned table has a NOT NULL user_id (audit_logs/billing_events keep history after deletion)
  select array_agg(e) into no_user_id from unnest(expected) e
   where e not in ('audit_logs', 'billing_events')
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = e and column_name = 'user_id' and is_nullable = 'NO');
  assert no_user_id is null, format('tables without NOT NULL user_id: %s', no_user_id);

  -- server-only tables have no client write privileges
  foreach t in array array['subscriptions','subscription_entitlements','ai_usage','ai_action_logs','audit_logs',
                           'billing_events','sync_logs','task_history','billing_customers'] loop
    assert not has_table_privilege('authenticated', 'public.' || t, 'INSERT')
       and not has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
       and not has_table_privilege('authenticated', 'public.' || t, 'DELETE'),
      format('authenticated can write %s', t);
  end loop;

  -- soft deletion columns
  foreach t in array array['tasks','calendar_events','study_sessions','documents','subjects','flashcard_decks','ai_conversations'] loop
    assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'deleted_at'),
      format('%s lacks deleted_at', t);
  end loop;

  -- tasks.due_date must be a date (date-only deadline)
  assert (select data_type from information_schema.columns where table_schema='public' and table_name='tasks' and column_name='due_date') = 'date',
    'tasks.due_date must be date';

  -- enums mirror packages/types
  assert enum_range(null::public.task_status)::text = '{todo,in_progress,completed,archived}', 'task_status drift';
  assert array_length(enum_range(null::public.task_type), 1) = 14, 'task_type drift';
  assert array_length(enum_range(null::public.notification_category), 1) = 12, 'notification_category drift';
  assert array_length(enum_range(null::public.event_type), 1) = 11, 'event_type drift';
end;
$$;
