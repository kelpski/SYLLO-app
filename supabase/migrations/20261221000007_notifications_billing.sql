-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0007 · Notifications, device tokens, subscriptions, entitlements,
--                billing webhook ledger
-- ─────────────────────────────────────────────────────────────────────────────

-- ── notifications (server-scheduled; clients read / mark read / dismiss) ────
create table public.notifications (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  category          public.notification_category not null,
  status            public.notification_status not null default 'scheduled',
  title             text not null check (char_length(title) between 1 and 200),
  body              text check (body is null or char_length(body) <= 1000),
  data              jsonb not null default '{}'::jsonb,
  task_id           uuid references public.tasks (id) on delete cascade,
  calendar_event_id uuid references public.calendar_events (id) on delete cascade,
  study_session_id  uuid references public.study_sessions (id) on delete cascade,
  assessment_id     uuid references public.assessments (id) on delete cascade,
  dedupe_key        text check (dedupe_key is null or char_length(dedupe_key) <= 200),
  group_key         text,
  scheduled_for     timestamptz not null,
  sent_at           timestamptz,
  read_at           timestamptz,
  dismissed_at      timestamptz,
  error             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1,
  constraint notifications_dedupe_key unique (user_id, dedupe_key)
);

comment on column public.notifications.dedupe_key is 'Stable key (e.g. "homework_deadline:<task_id>:<due_date>") so re-planning never duplicates reminders.';

create index notifications_user_inbox on public.notifications (user_id, scheduled_for desc);
create index notifications_due on public.notifications (scheduled_for) where status = 'scheduled';
create index notifications_task on public.notifications (task_id);
create index notifications_event on public.notifications (calendar_event_id);
create index notifications_session on public.notifications (study_session_id);
create index notifications_assessment on public.notifications (assessment_id);

create trigger notifications_touch before update on public.notifications
  for each row execute function public.touch_row();
create trigger notifications_same_owner before insert or update on public.notifications
  for each row execute function public.enforce_same_owner(
    'task_id', 'tasks', 'calendar_event_id', 'calendar_events',
    'study_session_id', 'study_sessions', 'assessment_id', 'assessments');

-- ── device_tokens (push) ────────────────────────────────────────────────────
create table public.device_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  platform      public.device_platform not null,
  token         text not null unique check (char_length(token) between 8 and 4096),
  device_name   text check (device_name is null or char_length(device_name) <= 120),
  app_version   text check (app_version is null or char_length(app_version) <= 40),
  locale        public.locale,
  last_seen_at  timestamptz not null default now(),
  revoked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  version       integer not null default 1
);

create index device_tokens_user on public.device_tokens (user_id) where revoked_at is null;

create trigger device_tokens_touch before update on public.device_tokens
  for each row execute function public.touch_row();

-- A physical device can switch accounts: move the token to the caller.
create or replace function public.register_device_token(
  p_token text,
  p_platform public.device_platform,
  p_device_name text default null,
  p_app_version text default null,
  p_locale public.locale default null
)
returns public.device_tokens
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  result public.device_tokens;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from public.device_tokens where token = p_token and user_id <> uid;
  insert into public.device_tokens as d (user_id, platform, token, device_name, app_version, locale)
  values (uid, p_platform, p_token, p_device_name, p_app_version, p_locale)
  on conflict (token) do update
    set platform = excluded.platform,
        device_name = coalesce(excluded.device_name, d.device_name),
        app_version = coalesce(excluded.app_version, d.app_version),
        locale = coalesce(excluded.locale, d.locale),
        last_seen_at = now(),
        revoked_at = null
  returning d.* into result;
  return result;
end;
$$;

revoke execute on function public.register_device_token(text, public.device_platform, text, text, public.locale) from public, anon;
grant execute on function public.register_device_token(text, public.device_platform, text, text, public.locale) to authenticated;

-- ── subscriptions (written by Stripe / RevenueCat webhooks only) ────────────
create table public.subscriptions (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references auth.users (id) on delete cascade,
  provider                  public.billing_provider not null,
  provider_customer_id      text,
  provider_subscription_id  text not null,
  plan                      public.subscription_plan not null default 'pro',
  status                    public.subscription_status not null,
  product_id                text,
  price_id                  text,
  billing_interval          text check (billing_interval is null or billing_interval in ('month', 'year')),
  current_period_start      timestamptz,
  current_period_end        timestamptz,
  trial_ends_at             timestamptz,
  grace_period_ends_at      timestamptz,
  cancel_at_period_end      boolean not null default false,
  canceled_at               timestamptz,
  ended_at                  timestamptz,
  metadata                  jsonb not null default '{}'::jsonb,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  version                   integer not null default 1,
  constraint subscriptions_provider_key unique (provider, provider_subscription_id)
);

comment on table public.subscriptions is 'Billing state mirrored from Stripe (web) / RevenueCat (mobile). Clients can read their own rows but never write.';

create index subscriptions_user on public.subscriptions (user_id, status);
create index subscriptions_customer on public.subscriptions (provider, provider_customer_id);

create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_row();

create table public.subscription_entitlements (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  subscription_id  uuid references public.subscriptions (id) on delete set null,
  entitlement      text not null check (entitlement ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  is_active        boolean not null default true,
  source           public.billing_provider not null,
  starts_at        timestamptz not null default now(),
  expires_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  version          integer not null default 1,
  constraint subscription_entitlements_unique unique (user_id, entitlement, source)
);

comment on table public.subscription_entitlements is 'Server-computed feature entitlements (e.g. "pro"). The API enforces limits from here, never from client state.';

create index subscription_entitlements_user on public.subscription_entitlements (user_id, entitlement) where is_active;
create index subscription_entitlements_subscription on public.subscription_entitlements (subscription_id);

create trigger subscription_entitlements_touch before update on public.subscription_entitlements
  for each row execute function public.touch_row();
create trigger subscription_entitlements_same_owner before insert or update on public.subscription_entitlements
  for each row execute function public.enforce_same_owner('subscription_id', 'subscriptions');

-- Does the caller currently hold an entitlement?
create or replace function public.has_entitlement(p_entitlement text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscription_entitlements e
    where e.user_id = (select auth.uid())
      and e.entitlement = p_entitlement
      and e.is_active
      and e.starts_at <= now()
      and (e.expires_at is null or e.expires_at > now())
  )
$$;

-- ── billing_events (webhook idempotency ledger; service role only) ──────────
create table public.billing_events (
  id                 uuid primary key default gen_random_uuid(),
  provider           public.billing_provider not null,
  provider_event_id  text not null,
  event_type         text not null,
  user_id            uuid references auth.users (id) on delete set null,
  status             public.billing_event_status not null default 'received',
  payload            jsonb not null default '{}'::jsonb,
  error              text,
  received_at        timestamptz not null default now(),
  processed_at       timestamptz,
  created_at         timestamptz not null default now(),
  constraint billing_events_provider_event_key unique (provider, provider_event_id)
);

comment on table public.billing_events is 'Webhook ledger: insert ... on conflict (provider, provider_event_id) do nothing makes webhook handling idempotent. Service role only.';

create index billing_events_user on public.billing_events (user_id);
create index billing_events_received on public.billing_events (received_at);
