-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0009 · Privacy: data export, account deletion, retention purge
-- ─────────────────────────────────────────────────────────────────────────────

-- ── export_my_data(): every row the caller owns, as one JSON document ───────
-- SECURITY INVOKER: runs with the caller's privileges, so RLS applies on top of
-- the explicit user_id filter. Secret references are stripped.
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
    'notifications', 'device_tokens', 'subscriptions', 'subscription_entitlements',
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

comment on function public.export_my_data() is 'GDPR data portability: returns all of the caller''s rows (secrets stripped). Storage files are listed by path; download them separately with signed URLs.';

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ── delete_my_account(): irreversible self-service deletion ─────────────────
-- Preferred path is the server route (POST /api/v1/account/delete) which first
-- removes the caller's Storage objects (<uid>/… in every bucket) with the
-- Storage API, cancels billing, then calls auth.admin.deleteUser(uid). This
-- function is the database half of that flow and a safe fallback: deleting the
-- auth.users row cascades to every user-owned table.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  insert into public.audit_logs (user_id, actor, action, entity_type, entity_id, metadata)
  values (null, 'user', 'account.deleted', 'auth.users', null,
          jsonb_build_object('deleted_at', now()));

  delete from auth.users where id = uid;
end;
$$;

comment on function public.delete_my_account() is 'Deletes the caller''s auth user; ON DELETE CASCADE removes all of their data. Storage objects must be removed by the server first.';

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ── purge_expired_data(): scheduled retention job (service role only) ───────
-- Returns counts plus `storage_objects` [{bucket, path}] that the caller (cron
-- endpoint) must delete with the Storage API, because SQL cannot remove files.
create or replace function public.purge_expired_data(
  p_soft_delete_retention interval default interval '30 days',
  p_import_upload_retention interval default interval '7 days',
  p_log_retention interval default interval '90 days'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff timestamptz := now() - p_soft_delete_retention;
  import_cutoff timestamptz := now() - p_import_upload_retention;
  log_cutoff timestamptz := now() - p_log_retention;
  objects jsonb := '[]'::jsonb;
  counts jsonb := '{}'::jsonb;
  n integer;
begin
  perform set_config('syllo.actor', 'system', true);

  -- 1. collect files belonging to rows that are about to be hard-deleted
  select coalesce(jsonb_agg(jsonb_build_object('bucket', d.storage_bucket, 'path', d.storage_path)), '[]'::jsonb)
    into objects
  from public.documents d
  where d.deleted_at < cutoff and d.storage_path is not null;

  objects := objects || coalesce((
    select jsonb_agg(jsonb_build_object('bucket', a.storage_bucket, 'path', a.storage_path))
    from public.task_attachments a
    join public.tasks t on t.id = a.task_id
    where t.deleted_at < cutoff), '[]'::jsonb);

  -- 2. Smart Import originals past retention (unless the student opted to keep them)
  with expired as (
    update public.import_batches b
       set original_deleted_at = now()
     where not b.retain_upload
       and b.original_deleted_at is null
       and cardinality(b.storage_paths) > 0
       and (b.status in ('confirmed', 'cancelled', 'failed') or b.created_at < import_cutoff)
    returning b.storage_bucket, b.storage_paths
  )
  select objects || coalesce(jsonb_agg(jsonb_build_object('bucket', e.storage_bucket, 'path', p)), '[]'::jsonb),
         count(*)
    into objects, n
  from expired e, unnest(e.storage_paths) as p;
  counts := counts || jsonb_build_object('import_upload_files', n);

  -- 3. hard-delete soft-deleted rows past retention (children cascade)
  delete from public.tasks where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('tasks', n);
  delete from public.calendar_events where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('calendar_events', n);
  delete from public.study_sessions where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('study_sessions', n);
  delete from public.documents where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('documents', n);
  delete from public.flashcard_decks where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('flashcard_decks', n);
  delete from public.ai_conversations where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('ai_conversations', n);
  delete from public.subjects where deleted_at < cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('subjects', n);

  -- 4. operational data
  delete from public.notifications
   where scheduled_for < log_cutoff and status in ('sent', 'failed', 'cancelled');
  get diagnostics n = row_count; counts := counts || jsonb_build_object('notifications', n);
  delete from public.sync_logs where started_at < log_cutoff;
  get diagnostics n = row_count; counts := counts || jsonb_build_object('sync_logs', n);
  update public.billing_events set payload = '{}'::jsonb
   where received_at < log_cutoff and payload <> '{}'::jsonb and status in ('processed', 'ignored');
  get diagnostics n = row_count; counts := counts || jsonb_build_object('billing_payloads_scrubbed', n);
  update public.ai_action_logs set confirmation_token = null
   where confirmation_token is not null and confirmation_expires_at < now();
  get diagnostics n = row_count; counts := counts || jsonb_build_object('expired_confirmation_tokens', n);

  return jsonb_build_object('purged_at', now(), 'counts', counts, 'storage_objects', objects);
end;
$$;

comment on function public.purge_expired_data(interval, interval, interval) is
  'Retention job: hard-deletes rows soft-deleted > 30 days ago, expires Smart Import uploads, prunes logs. Returns storage objects to delete via the Storage API.';

revoke execute on function public.purge_expired_data(interval, interval, interval) from public, anon, authenticated;
grant execute on function public.purge_expired_data(interval, interval, interval) to service_role;
