-- Include billing_customers (added in 20261224000014) in the GDPR data export.
-- Same function as 20261221000009, with one more table in export_tables.

create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t text;
  rows jsonb;
  data jsonb := '{}'::jsonb;
  hidden text[] := array[
    'search_vector', 'embedding', 'credentials_ref', 'sync_cursor',
    'access_token_ref', 'refresh_token_ref', 'confirmation_token'
  ];
  export_tables text[] := array[
    'profiles', 'user_preferences', 'notification_preferences', 'consent_records',
    'academic_terms', 'subjects', 'folders', 'assessments',
    'tasks', 'task_subtasks', 'task_dependencies', 'task_attachments', 'task_history', 'task_sources',
    'calendar_connections', 'recurring_events', 'calendar_events', 'school_lessons',
    'availability_rules', 'study_plans', 'study_plan_versions', 'study_sessions', 'packing_items',
    'grade_weights', 'grades', 'academic_goals',
    'documents', 'document_chunks', 'flashcard_decks', 'flashcards', 'flashcard_reviews',
    'quizzes', 'quiz_questions', 'quiz_attempts', 'quiz_answers',
    'ai_conversations', 'ai_messages', 'ai_action_logs', 'ai_usage',
    'import_batches', 'import_candidates', 'school_connections', 'sync_logs',
    'notifications', 'device_tokens', 'subscriptions', 'subscription_entitlements', 'billing_customers',
    'feedback', 'audit_logs'
  ];
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  foreach t in array export_tables loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(r) - $2 order by r.created_at), ''[]''::jsonb) from public.%I r where r.user_id = $1',
      t)
      into rows
      using uid, hidden;
    data := data || jsonb_build_object(t, rows);
  end loop;

  return jsonb_build_object(
    'format', 'syllo-export',
    'format_version', 1,
    'exported_at', now(),
    'user_id', uid,
    'email', auth.jwt() ->> 'email',
    'data', data
  );
end;
$$;
