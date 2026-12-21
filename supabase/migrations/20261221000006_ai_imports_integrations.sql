-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0006 · AI assistant, Smart Import, school integrations, sync logs
-- ─────────────────────────────────────────────────────────────────────────────

-- ── ai_conversations / ai_messages ──────────────────────────────────────────
create table public.ai_conversations (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  title            text check (title is null or char_length(title) <= 200),
  context          jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object'),
  last_message_at  timestamptz,
  archived_at      timestamptz,
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          integer not null default 1
);

comment on column public.ai_conversations.context is 'Entity the chat was opened from, e.g. {"task_id": "…"}. Never secrets.';

create index ai_conversations_user on public.ai_conversations (user_id, last_message_at desc nulls last) where deleted_at is null;
create index ai_conversations_deleted on public.ai_conversations (deleted_at) where deleted_at is not null;

create trigger ai_conversations_touch before update on public.ai_conversations
  for each row execute function public.touch_row();

create table public.ai_messages (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  conversation_id  uuid not null references public.ai_conversations (id) on delete cascade,
  role             public.ai_message_role not null,
  content          text not null default '',
  tool_calls       jsonb,
  tool_call_id     text,
  model            text,
  input_tokens     integer check (input_tokens >= 0),
  output_tokens    integer check (output_tokens >= 0),
  created_at       timestamptz not null default now()
);

comment on table public.ai_messages is 'Chat transcript. Written by the server (service role) so assistant/tool turns cannot be forged by clients; owners can read and delete.';

create index ai_messages_conversation on public.ai_messages (conversation_id, created_at);
create index ai_messages_user on public.ai_messages (user_id, created_at desc);

create trigger ai_messages_same_owner before insert or update on public.ai_messages
  for each row execute function public.enforce_same_owner('conversation_id', 'ai_conversations');

alter table public.feedback
  add constraint feedback_ai_message_id_fkey foreign key (ai_message_id)
  references public.ai_messages (id) on delete set null;
create index feedback_ai_message on public.feedback (ai_message_id);

-- ── ai_action_logs (tool calls with preview → confirm → execute → undo) ────
create table public.ai_action_logs (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  conversation_id          uuid references public.ai_conversations (id) on delete set null,
  message_id               uuid references public.ai_messages (id) on delete set null,
  tool_name                text not null check (char_length(tool_name) between 1 and 80),
  arguments                jsonb not null default '{}'::jsonb,
  preview                  jsonb,
  status                   public.ai_action_status not null default 'previewed',
  confirmation_token       text unique,
  confirmation_expires_at  timestamptz,
  result                   jsonb,
  error                    text,
  affected_entities        jsonb not null default '[]'::jsonb,
  undo_payload             jsonb,
  confirmed_at             timestamptz,
  executed_at              timestamptz,
  undone_at                timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  version                  integer not null default 1
);

comment on table public.ai_action_logs is 'Every AI tool invocation. Destructive or bulk tools stop at previewed until the student confirms with confirmation_token. Server-written only.';
comment on column public.ai_action_logs.confirmation_token is 'Single-use random token (store a SHA-256 hex digest, not the raw value) required to confirm a previewed action.';
comment on column public.ai_action_logs.undo_payload is 'Data needed to revert an executed action (previous row values).';

create index ai_action_logs_user on public.ai_action_logs (user_id, created_at desc);
create index ai_action_logs_conversation on public.ai_action_logs (conversation_id);
create index ai_action_logs_message on public.ai_action_logs (message_id);

create trigger ai_action_logs_touch before update on public.ai_action_logs
  for each row execute function public.touch_row();
create trigger ai_action_logs_same_owner before insert or update on public.ai_action_logs
  for each row execute function public.enforce_same_owner('conversation_id', 'ai_conversations', 'message_id', 'ai_messages');

-- ── ai_usage (per user, per day, per kind) ──────────────────────────────────
create table public.ai_usage (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  usage_date     date not null,
  kind           public.ai_usage_kind not null,
  request_count  integer not null default 0 check (request_count >= 0),
  input_tokens   bigint not null default 0 check (input_tokens >= 0),
  output_tokens  bigint not null default 0 check (output_tokens >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  version        integer not null default 1,
  constraint ai_usage_unique unique (user_id, usage_date, kind)
);

comment on table public.ai_usage is 'AI quota counters. usage_date is the student''s local date. Readable by the owner; written only by the server via increment_ai_usage().';

create trigger ai_usage_touch before update on public.ai_usage
  for each row execute function public.touch_row();

-- Atomic counter increment for the server (service role only).
create or replace function public.increment_ai_usage(
  p_user_id uuid,
  p_kind public.ai_usage_kind,
  p_usage_date date,
  p_requests integer default 1,
  p_input_tokens bigint default 0,
  p_output_tokens bigint default 0
)
returns public.ai_usage
language sql
security definer
set search_path = ''
as $$
  insert into public.ai_usage as u (user_id, usage_date, kind, request_count, input_tokens, output_tokens)
  values (p_user_id, p_usage_date, p_kind, greatest(p_requests, 0), greatest(p_input_tokens, 0), greatest(p_output_tokens, 0))
  on conflict (user_id, usage_date, kind) do update
    set request_count = u.request_count + excluded.request_count,
        input_tokens  = u.input_tokens + excluded.input_tokens,
        output_tokens = u.output_tokens + excluded.output_tokens
  returning u.*;
$$;

revoke execute on function public.increment_ai_usage(uuid, public.ai_usage_kind, date, integer, bigint, bigint) from public;

-- ── import_batches / import_candidates (Smart Import) ───────────────────────

-- True when every storage path lives under "<owner>/…" (storage RLS prefix).
create or replace function public.paths_owned_by(paths text[], owner_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(bool_and(p like owner_id::text || '/%'), true) from unnest(paths) as p
$$;

create table public.import_batches (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  kind                 public.import_kind not null,
  status               public.import_batch_status not null default 'uploaded',
  title                text check (title is null or char_length(title) <= 200),
  content_hash         text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  storage_bucket       text not null default 'imports' check (storage_bucket = 'imports'),
  storage_paths        text[] not null default '{}',
  text_length          integer check (text_length >= 0),
  extracted            jsonb,
  model                text,
  error                text,
  candidate_count      integer not null default 0 check (candidate_count >= 0),
  retain_upload        boolean not null default false,
  original_deleted_at  timestamptz,
  processed_at         timestamptz,
  confirmed_at         timestamptz,
  idempotency_key      text check (idempotency_key is null or char_length(idempotency_key) between 8 and 200),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1,
  constraint import_batches_idempotency_key unique (user_id, idempotency_key),
  constraint import_batches_paths_owner check (public.paths_owned_by(storage_paths, user_id))
);

comment on column public.import_batches.content_hash is 'SHA-256 (hex) of the uploaded content; used to warn about re-importing the same screenshot/PDF/text.';
comment on column public.import_batches.retain_upload is 'Keep the original upload after review (opt-in). Otherwise purge_expired_data() schedules it for deletion.';
comment on column public.import_batches.original_deleted_at is 'When the original upload was removed from storage.';

create index import_batches_user on public.import_batches (user_id, created_at desc);
create index import_batches_user_hash on public.import_batches (user_id, content_hash);
create index import_batches_pending_purge on public.import_batches (created_at)
  where not retain_upload and original_deleted_at is null;

create trigger import_batches_touch before update on public.import_batches
  for each row execute function public.touch_row();

create table public.import_candidates (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  batch_id               uuid not null references public.import_batches (id) on delete cascade,
  position               integer not null default 0,
  status                 public.import_candidate_status not null default 'pending',
  extracted              jsonb not null default '{}'::jsonb,
  title                  text check (title is null or char_length(title) <= 300),
  subject_name           text check (subject_name is null or char_length(subject_name) <= 120),
  subject_id             uuid references public.subjects (id) on delete set null,
  task_type              public.task_type,
  due_date               date,
  due_time               time,
  estimated_minutes      integer check (estimated_minutes between 0 and 10080),
  original_instructions  text,
  confidence             numeric(4, 3) check (confidence between 0 and 1),
  field_confidence       jsonb not null default '{}'::jsonb,
  duplicate_of_task_id   uuid references public.tasks (id) on delete set null,
  duplicate_score        numeric(4, 3) check (duplicate_score between 0 and 1),
  missing_fields         text[] not null default '{}',
  selected               boolean not null default true,
  confirmed_task_id      uuid references public.tasks (id) on delete set null,
  idempotency_key        text check (idempotency_key is null or char_length(idempotency_key) between 8 and 200),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  version                integer not null default 1,
  constraint import_candidates_idempotency_key unique (user_id, idempotency_key)
);

comment on table public.import_candidates is 'Tasks extracted by Smart Import awaiting the student''s review. Nothing becomes a task without confirmation.';

create index import_candidates_batch on public.import_candidates (batch_id, position);
create index import_candidates_user on public.import_candidates (user_id);
create index import_candidates_subject on public.import_candidates (subject_id);
create index import_candidates_duplicate on public.import_candidates (duplicate_of_task_id);
create index import_candidates_confirmed on public.import_candidates (confirmed_task_id);

create trigger import_candidates_touch before update on public.import_candidates
  for each row execute function public.touch_row();
create trigger import_candidates_same_owner before insert or update on public.import_candidates
  for each row execute function public.enforce_same_owner(
    'batch_id', 'import_batches', 'subject_id', 'subjects',
    'duplicate_of_task_id', 'tasks', 'confirmed_task_id', 'tasks');

-- ── school_connections (E-klase etc.) ───────────────────────────────────────
create table public.school_connections (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  provider             public.school_provider not null,
  status               public.connection_status not null default 'pending',
  scopes               text[] not null default '{}',
  external_account_id  text,
  display_name         text check (display_name is null or char_length(display_name) <= 120),
  school_name          text check (school_name is null or char_length(school_name) <= 160),
  access_token_ref     text,
  refresh_token_ref    text,
  token_expires_at     timestamptz,
  last_synced_at       timestamptz,
  last_error           text,
  metadata             jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  version              integer not null default 1,
  constraint school_connections_account_key unique (user_id, provider, external_account_id)
);

comment on table public.school_connections is 'Authorised connections to school platforms. School passwords are NEVER collected or stored — only OAuth-style delegated access via official APIs.';
comment on column public.school_connections.access_token_ref is 'Opaque reference to an encrypted token held server-side (e.g. Supabase Vault secret id). Never the token itself.';
comment on column public.school_connections.refresh_token_ref is 'Opaque reference to an encrypted refresh token held server-side. Never the token itself.';

create index school_connections_user on public.school_connections (user_id);

create trigger school_connections_touch before update on public.school_connections
  for each row execute function public.touch_row();

-- ── task_sources (provenance of imported/synced tasks) ──────────────────────
create table public.task_sources (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  task_id               uuid not null references public.tasks (id) on delete cascade,
  source                public.task_source not null,
  import_batch_id       uuid references public.import_batches (id) on delete set null,
  import_candidate_id   uuid references public.import_candidates (id) on delete set null,
  school_connection_id  uuid references public.school_connections (id) on delete set null,
  ai_action_log_id      uuid references public.ai_action_logs (id) on delete set null,
  external_id           text,
  source_url            text check (source_url is null or source_url ~* '^https?://'),
  captured_text         text,
  metadata              jsonb not null default '{}'::jsonb,
  captured_at           timestamptz not null default now(),
  created_at            timestamptz not null default now()
);

comment on table public.task_sources is 'Where a task came from (import, sync, AI). A task may have several sources after merges.';

create index task_sources_task on public.task_sources (task_id);
create index task_sources_user on public.task_sources (user_id);
create index task_sources_batch on public.task_sources (import_batch_id);
create index task_sources_candidate on public.task_sources (import_candidate_id);
create index task_sources_connection on public.task_sources (school_connection_id);
create index task_sources_action on public.task_sources (ai_action_log_id);

create trigger task_sources_same_owner before insert or update on public.task_sources
  for each row execute function public.enforce_same_owner(
    'task_id', 'tasks', 'import_batch_id', 'import_batches', 'import_candidate_id', 'import_candidates',
    'school_connection_id', 'school_connections', 'ai_action_log_id', 'ai_action_logs');

-- ── sync_logs (service role writes only) ────────────────────────────────────
create table public.sync_logs (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users (id) on delete cascade,
  school_connection_id    uuid references public.school_connections (id) on delete cascade,
  calendar_connection_id  uuid references public.calendar_connections (id) on delete cascade,
  status                  public.sync_status not null default 'started',
  started_at              timestamptz not null default now(),
  finished_at             timestamptz,
  items_created           integer not null default 0,
  items_updated           integer not null default 0,
  items_skipped           integer not null default 0,
  items_failed            integer not null default 0,
  error                   text,
  details                 jsonb not null default '{}'::jsonb,
  created_at              timestamptz not null default now(),
  constraint sync_logs_one_connection check (num_nonnulls(school_connection_id, calendar_connection_id) <= 1)
);

create index sync_logs_user on public.sync_logs (user_id, started_at desc);
create index sync_logs_school_connection on public.sync_logs (school_connection_id, started_at desc);
create index sync_logs_calendar_connection on public.sync_logs (calendar_connection_id, started_at desc);

create trigger sync_logs_same_owner before insert or update on public.sync_logs
  for each row execute function public.enforce_same_owner(
    'school_connection_id', 'school_connections', 'calendar_connection_id', 'calendar_connections');
