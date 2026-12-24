-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0016 · Shared rate limiter + security hardening (Phase 8B)
--
-- 1. rate_limit_buckets + consume_rate_limit(): a fixed-window counter shared by every
--    serverless instance of apps/web (the in-memory limiter is per instance).
--    Keys are HMAC-SHA-256 digests computed by the server; no raw IP addresses, emails or
--    user ids ever reach this table (the function rejects anything that is not 64 hex chars).
--    Only the service role may call the function; clients have no access to the table.
-- 2. purge_rate_limit_buckets() + purge_expired_data() now also drops expired buckets.
-- 3. The private `attachments` bucket gets a MIME allowlist (it accepted any type before).
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. rate_limit_buckets ───────────────────────────────────────────────────
create table public.rate_limit_buckets (
  key_hash        text        not null check (key_hash ~ '^[0-9a-f]{64}$'),
  window_seconds  integer     not null check (window_seconds between 1 and 604800),
  window_start    timestamptz not null,
  count           integer     not null default 0 check (count >= 0),
  expires_at      timestamptz not null,
  primary key (key_hash, window_seconds, window_start)
);

comment on table public.rate_limit_buckets is
  'Shared fixed-window rate-limit counters (server-only). key_hash is an HMAC-SHA-256 digest; never a raw IP, email or user id.';

create index rate_limit_buckets_expires_at on public.rate_limit_buckets (expires_at);

alter table public.rate_limit_buckets enable row level security;
-- Server-only: no policies, no client privileges. consume_rate_limit() (SECURITY DEFINER) is the
-- only writer; the service role keeps table access for maintenance.
revoke all on table public.rate_limit_buckets from public, anon, authenticated;
grant select, delete on table public.rate_limit_buckets to service_role;

-- consume_rate_limit(key, limit, window_seconds): atomically counts one request in the current
-- window and returns whether it is allowed, how many remain and when the window resets.
create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz, current_count integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now    timestamptz := clock_timestamp();
  v_start  timestamptz;
  v_reset  timestamptz;
  v_count  integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'rate limit key must be a SHA-256 hex digest' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000000 then
    raise exception 'rate limit must be between 1 and 1000000' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 604800 then
    raise exception 'rate limit window must be between 1 second and 7 days' using errcode = '22023';
  end if;

  -- Windows are aligned to the epoch so every instance agrees on the boundaries.
  v_start := to_timestamp(floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds);
  v_reset := v_start + make_interval(secs => p_window_seconds);

  insert into public.rate_limit_buckets as b (key_hash, window_seconds, window_start, count, expires_at)
  values (p_key, p_window_seconds, v_start, 1, v_reset)
  on conflict (key_hash, window_seconds, window_start) do update
    set count = least(b.count, 2147483646) + 1
  returning b.count into v_count;

  return query select v_count <= p_limit, greatest(p_limit - v_count, 0), v_reset, v_count;
end;
$$;

comment on function public.consume_rate_limit(text, integer, integer) is
  'Shared fixed-window rate limiter for apps/web (service role only). p_key must be an HMAC-SHA-256 hex digest.';

revoke execute on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- purge_rate_limit_buckets(): drops windows that ended more than p_grace ago. Cheap; safe to
-- call from any cron (purge_expired_data() calls it too).
create or replace function public.purge_rate_limit_buckets(p_grace interval default interval '1 hour')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.rate_limit_buckets where expires_at < now() - p_grace;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.purge_rate_limit_buckets(interval) from public, anon, authenticated;
grant execute on function public.purge_rate_limit_buckets(interval) to service_role;

-- ── 2. purge_expired_data(): same as 0009, plus expired rate-limit buckets ──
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

  -- 5. shared rate-limit windows that have ended (added in 0016)
  counts := counts || jsonb_build_object('rate_limit_buckets', public.purge_rate_limit_buckets());

  return jsonb_build_object('purged_at', now(), 'counts', counts, 'storage_objects', objects);
end;
$$;

comment on function public.purge_expired_data(interval, interval, interval) is
  'Retention job: hard-deletes rows soft-deleted > 30 days ago, expires Smart Import uploads, prunes logs and ended rate-limit windows. Returns storage objects to delete via the Storage API.';

revoke execute on function public.purge_expired_data(interval, interval, interval) from public, anon, authenticated;
grant execute on function public.purge_expired_data(interval, interval, interval) to service_role;

-- ── 3. attachments bucket: MIME allowlist (skipped without the storage schema) ──
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present: skipping attachments MIME allowlist';
    return;
  end if;
  -- Assistant uploads (images, text) and document-like task attachments only. HTML, SVG and
  -- scripts are refused, so a signed URL can never serve active content.
  update storage.buckets
     set allowed_mime_types = array[
       'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'image/gif',
       'application/pdf', 'text/plain', 'text/markdown',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
     ]
   where id = 'attachments';
end;
$$;
