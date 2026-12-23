-- ─────────────────────────────────────────────────────────────────────────────
-- Syllo · 0014 · Billing customers + out-of-order protection for subscription events
--
-- billing_customers maps a student to their payment-provider customer (a Stripe customer is
-- created before any subscription exists, so it cannot live on `subscriptions`). Server-written
-- only (service role); the student can read their own row.
--
-- subscriptions.provider_event_at records the provider timestamp (Stripe `event.created`,
-- RevenueCat `event_timestamp_ms`) of the last event applied to the row, so a late, older
-- webhook delivery never overwrites newer state.
-- ─────────────────────────────────────────────────────────────────────────────

create table public.billing_customers (
  user_id               uuid not null references auth.users (id) on delete cascade,
  provider              public.billing_provider not null,
  provider_customer_id  text not null check (char_length(provider_customer_id) between 1 and 255),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  version               integer not null default 1,
  primary key (user_id, provider),
  constraint billing_customers_provider_customer_key unique (provider, provider_customer_id)
);

comment on table public.billing_customers is
  'Payment-provider customer per student (e.g. Stripe customer id). Written by the server only.';

create trigger billing_customers_touch before update on public.billing_customers
  for each row execute function public.touch_row();

alter table public.billing_customers enable row level security;
revoke all on table public.billing_customers from public, anon, authenticated;
grant all on table public.billing_customers to service_role;
grant select on table public.billing_customers to authenticated;
create policy billing_customers_owner_select on public.billing_customers
  for select to authenticated using (user_id = (select auth.uid()));

alter table public.subscriptions
  add column if not exists provider_event_at timestamptz;

comment on column public.subscriptions.provider_event_at is
  'Provider timestamp of the newest webhook event applied to this row (older deliveries are ignored).';

create index if not exists subscription_entitlements_source_user
  on public.subscription_entitlements (user_id, source);
