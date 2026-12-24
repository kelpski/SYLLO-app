# Deploying the web app (`apps/web`)

The web app is a Next.js 16 (App Router) application that also hosts the server API
(`/api/v1/*`) used by the mobile app. It is designed to run on **Vercel** at
`https://app.zerrlo.example`; the marketing site (`SYLLO-website`) runs at `https://zerrlo.example`.

## 1. Environment variables

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | public | yes | Supabase project URL. Without it every auth page shows a "not connected" notice and `/api/v1/*` returns `requires_configuration`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | yes | Supabase anon (publishable) key. RLS is the security boundary. |
| `SUPABASE_SERVICE_ROLE_KEY` | server | for account deletion, webhooks, cron | Bypasses RLS. Only read in `server-only` modules (`lib/supabase/admin.ts`). Never prefix with `NEXT_PUBLIC_`. |
| `APP_WEB_URL` | server | yes in production | Canonical URL, e.g. `https://app.zerrlo.example`. Used to build auth redirect URLs. Falls back to `https://$VERCEL_URL`, then `http://localhost:3000`. |
| `APP_MARKETING_URL` | server | yes | e.g. `https://zerrlo.example`. Legal links point to `${APP_MARKETING_URL}/{locale}/terms` and `/privacy`. |
| `CRON_SECRET` | server | for `/api/v1/cron/*` | Sent by the scheduler as `Authorization: Bearer <secret>`. |
| `SYLLO_DEMO_MODE` | server | no | `true` shows the demo sign-in button. **Ignored when `NODE_ENV=production`.** |
| `SYLLO_DEMO_EMAIL`, `SYLLO_DEMO_PASSWORD` | server | no | Override the seeded demo student (`demo@syllo.dev` / `syllo-demo-2026`, see `supabase/seed/seed.sql`). Never used when `NODE_ENV=production`. |
| `OPENAI_API_KEY` (+ optional `OPENAI_BASE_URL`, `OPENAI_*_MODEL`, `AI_*` limits) | server | for AI | Assistant, image import, task explain/break-down. Without it those show an honest "not configured" state; pasted-text and PDF import, NL quick add (lexicon) and all planning keep working. |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` | server | for Google Calendar | OAuth redirect URI: `${NEXT_PUBLIC_SITE_URL}/api/v1/integrations/google/callback`. |
| `INTEGRATION_TOKEN_ENCRYPTION_KEY` (+ `_ID`, `_PREVIOUS`, `_PREVIOUS_ID` for rotation) | server | for calendar connections | AES-GCM key for OAuth tokens (stored encrypted in `calendar_connections.credentials_ref`); also signs the OAuth state cookie. |
| `EXPO_ACCESS_TOKEN`, `EXPO_PUSH_SECURITY_ENABLED` | server | for push | Used by `/api/v1/cron/notifications`. Without push, reminders still appear in the in-app inbox. |
| `EKLASE_INTEGRATION_ENABLED`, `MICROSOFT_CLIENT_*` | server | no | Drive the honest status in Integrations (no connection flow for them yet). |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY` | server | for web payments | Webhook endpoint: `${NEXT_PUBLIC_SITE_URL}/api/v1/webhooks/stripe`. Subscribe it to `checkout.session.completed`, `customer.subscription.*` and `invoice.payment_failed` / `invoice.paid`. Enable the Billing Portal (cancel, update payment method, switch price). |
| `REVENUECAT_SECRET_API_KEY` | server | recommended | RevenueCat secret REST key: account deletion deletes the subscriber. Missing → logged `requires_configuration`, deletion continues. `REVENUECAT_EVENT_MAX_AGE_HOURS` (default 72) is the webhook replay window. |
| `REVENUECAT_WEBHOOK_AUTH` | server | for app-store purchases | Paste the same value as the RevenueCat webhook "Authorization header". URL: `/api/v1/webhooks/revenuecat`. The app must log in to RevenueCat with the Supabase user id. |
| `BILLING_GRACE_DAYS` (default 7), `BILLING_PRO_MONTHLY_EUR` (4.99), `BILLING_PRO_YEARLY_EUR` (39.99) | server | no | Grace after a failed renewal, and the display prices. Keep the prices equal to the Stripe / App Store prices. |
| `NEXT_PUBLIC_SENTRY_DSN` (+ `NEXT_PUBLIC_SENTRY_ENVIRONMENT`, `NEXT_PUBLIC_SENTRY_ERROR_SAMPLE_RATE` default 1, `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` default 0) | public | no | Error monitoring (web + server). Without a DSN Sentry is not initialised and its browser SDK is not loaded. All events pass `lib/monitoring/scrub.ts`. |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | build | no | Source-map upload at build time (maps are deleted from the output afterwards). |
| `RATE_LIMIT_HASH_SECRET` | server | no | HMAC key for the shared rate limiter's stored digests; defaults to the service-role key. `SYLLO_RATE_LIMIT_STORE=memory` forces the per-instance limiter. |

Local development: copy the root `.env.example` to `apps/web/.env.local` and fill the Supabase
values (a local stack from `supabase start` prints them).

```bash
pnpm install
pnpm --filter @syllo/web dev        # http://localhost:3000
pnpm --filter @syllo/web build      # works without any env vars (pages are dynamic)
```

## 2. Supabase Auth settings

Dashboard → **Authentication → URL Configuration**

- **Site URL:** `https://app.zerrlo.example`
- **Redirect URLs** (allow list):
  - `https://app.zerrlo.example/auth/callback`
  - `https://app.zerrlo.example/auth/confirm`
  - `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/confirm` (development)
  - Preview deployments: `https://*-<team>.vercel.app/auth/callback` (only if you test auth on previews)
  - Mobile deep link (owned by `apps/mobile`), e.g. `zerrlo://auth/callback`

Dashboard → **Authentication → Providers → Email**

- Enable email sign-up and **Confirm email**.
- Minimum password length: **10** (the app enforces 10–72 chars, no single repeated character
  and a small common-password list — `packages/auth/src/password.ts`). Enable "leaked password
  protection" if your plan supports it.
- Enable **Secure password change** (requires a recent sign-in to change the password).

Dashboard → **Authentication → Email Templates** — the app supports both link styles:

- PKCE links (default `{{ .ConfirmationURL }}`) land on `/auth/callback?code=…`.
- Token-hash links work across devices; recommended templates:
  - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/onboarding`
  - Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`

Sign-up sends this user metadata, read by `handle_new_user()` (`supabase/migrations/…_auth_rls.sql`):
`preferred_name`, `birth_year`, `country`, `locale`, `age_confirmed`, `terms_version`,
`terms_accepted_at`, `privacy_version`, `privacy_accepted_at`.

### Google

1. Google Cloud Console → APIs & Services → Credentials → **OAuth client ID** (type *Web application*).
2. Authorised JavaScript origins: `https://app.zerrlo.example`.
3. Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
4. OAuth consent screen: scopes `openid`, `email`, `profile`; add the app's privacy policy URL.
5. Supabase → Providers → Google: paste client ID and secret, enable.

### Apple

1. Apple Developer → Identifiers → create a **Services ID** (e.g. `example.zerrlo.web`), enable
   *Sign in with Apple*, add domain `<project-ref>.supabase.co` and return URL
   `https://<project-ref>.supabase.co/auth/v1/callback`.
2. Keys → create a key with *Sign in with Apple*; note the Key ID and Team ID.
3. Supabase → Providers → Apple: enter the Services ID as client ID and generate the client
   secret (JWT) from the key. The secret expires after at most 6 months — put a renewal reminder
   in the calendar.
4. For the native iOS app also add the app's bundle ID to the Apple provider's client IDs.

### What users see when a provider is not configured

The sign-in page reads `GET <supabase>/auth/v1/settings` (cached 60 s). A disabled provider's
button is shown as **Not configured** and cannot be pressed. If the provider is disabled after
the page loaded, the callback maps Supabase's "provider is not enabled" error to an honest
message instead of a generic failure.

## 3. Vercel

1. Import the `SYLLO-app` repository. **Root directory:** `apps/web`. Framework: Next.js.
2. Install command: `pnpm install --frozen-lockfile` (Vercel detects pnpm from `packageManager`).
   Build command: `pnpm build` (Turborepo builds dependencies first; workspace packages are
   compiled from source via `transpilePackages`).
3. Add the environment variables above for *Production* and *Preview*. Use a separate Supabase
   project for previews if possible.
4. Region: `fra1` (Frankfurt) — closest to Latvia and to an EU Supabase project.
5. Cron: `apps/web/vercel.json` schedules `/api/v1/cron/notifications` (every 15 min — plans
   reminders per student, upserts by dedupe key, sends due pushes) and `/api/v1/cron/purge` (daily
   03:17 UTC — retention). Vercel sends `Authorization: Bearer $CRON_SECRET` automatically; both
   routes need `SUPABASE_SERVICE_ROLE_KEY`. The full `/api/v1` contract is in
   `docs/architecture/api.md`. Sub-daily crons need a Vercel Pro plan; on Hobby use Supabase
   `pg_cron` + `pg_net` (or any scheduler) to call the same URLs with the bearer secret.

## 4. Domains (`app.zerrlo.example`)

1. Vercel → Project → Domains → add `app.zerrlo.example`.
2. DNS: `CNAME app → cname.vercel-dns.com`.
3. Set `APP_WEB_URL=https://app.zerrlo.example` and update the Supabase Site URL / redirect URLs.
4. The marketing site links to `https://app.zerrlo.example/sign-in` and `/sign-up`.

## 5. Security headers

- `proxy.ts` sets a per-request nonce-based **Content-Security-Policy** (`lib/security/csp.ts`):
  scripts are nonce-locked (`'strict-dynamic'`), connections limited to self, Supabase
  (HTTPS + WSS) and Stripe; `frame-ancestors 'none'`; `upgrade-insecure-requests` in production.
- `next.config.ts` adds `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`
  (camera allowed for self — Smart Import photos), COOP, and HSTS (production only).
- Authenticated responses carry `Cache-Control: private, no-store`.

## 6. Server API conventions (`/api/v1`)

- Auth: Supabase cookie session (web) **or** `Authorization: Bearer <supabase access token>` (mobile).
- Success: `{ "data": … }`. Errors: `{ "error": { "code", "message", "details?", "requestId" } }`
  with codes `unauthorized | forbidden | validation_failed | not_found | rate_limited | unavailable
  | requires_configuration | subscription_required | conflict | internal`.
- Every response has `x-request-id`; rate-limited routes return `RateLimit-*` and `Retry-After`.
- Rate limits are shared across instances: `PostgresRateLimiter` calls `consume_rate_limit()`
  (migration 0016) whenever `SUPABASE_SERVICE_ROLE_KEY` is set, with HMAC-hashed keys; in-memory
  in local development and as the fallback if the database call fails. Unsafe user routes without
  their own rule get 120 requests/min per user.
- Cookie-authenticated POST/PUT/PATCH/DELETE must come from the app's own origin (or
  `APP_WEB_URL`); cross-site requests get `403 forbidden` (`details.reason = "cross_site"`).
- Logs are JSON and redacted (no tokens, emails, passwords or user content).

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | public | Liveness + which services are configured. |
| GET | `/api/v1/me` | user | Session info (user id, email, providers, session expiry). |
| POST | `/api/v1/account/sign-out-all` | user | Revokes every refresh token (all devices). |
| GET | `/api/v1/account/export` | user | JSON download from the `export_my_data()` RPC. |
| DELETE | `/api/v1/account` | user | Body `{ "confirmation": "DELETE", "password"? }`. Needs a sign-in within 10 min or the password. Deletes storage objects under `<user_id>/` in `imports`, `documents`, `attachments`, `avatars`, then the auth user (rows cascade). Requires `SUPABASE_SERVICE_ROLE_KEY`. |

## 7. Pre-launch checklist

- [ ] Legal review of the age policy (`packages/auth/src/age.ts`: minimum 13, Latvia's digital
      consent age 13, ambiguous birth years ask for confirmation; no parental-consent flow yet).
- [x] Shared rate-limit store (Postgres, automatic with the service-role key).
- [ ] Everything in `docs/deployment/GO_LIVE.md` (the full ordered checklist).
- [ ] Supabase redirect URLs contain only production/staging hosts.
- [ ] `SYLLO_DEMO_MODE` unset in production (it is ignored there anyway).
- [ ] Apple client secret renewal reminder.

## 8. Realtime sync

The web app subscribes (one channel per signed-in student, filtered by `user_id`) to
`postgres_changes` on the tables migration `0010` publishes — `tasks`, `task_subtasks`,
`subjects`, `calendar_events`, `study_sessions` — and invalidates the matching TanStack Query
caches (`components/shell/realtime-sync.tsx`). `recurring_events` and `school_lessons` are not
published yet; they refresh on window focus / navigation. Add them to the publication and to
`TABLE_KEYS` in `lib/data/queries.ts` together. RLS applies to change feeds.

## 9. Demo mode (development only)

1. `supabase db reset` loads `supabase/seed/seed.sql` (fictional student *Kristofers*).
2. Set `SYLLO_DEMO_MODE=true` in `apps/web/.env.local`.
3. The sign-in page shows **Open the demo account**, which signs in as `demo@syllo.dev`.
   The button and action are inert when `NODE_ENV=production`.

## 10. Tests

| Command | What |
| --- | --- |
| `pnpm --filter @syllo/web test` | Vitest unit tests (route policy, CSP, i18n, calendar/RRULE expansion, task filters, dashboard maths, colour tokens) |
| `pnpm --filter @syllo/web e2e` | Playwright E2E (registration, onboarding, subject, homework, completion). **Skipped unless `E2E_SUPABASE_URL` is set**; needs a local stack with email confirmation off. Optional `E2E_SUPABASE_ANON_KEY`, `E2E_BASE_URL` (reuse a running server), `E2E_PORT`. |

## 11. Implementation notes

- UI comes from `@syllo/ui` / `@syllo/design-tokens` (`app/globals.css`). `app/runtime-colors.css`
  re-declares subject and priority colour variables because Tailwind only inlines
  `@theme inline` values into utilities, while components reference them by name at runtime.
- Strings come from `@syllo/i18n`; web-only keys live in `apps/web/messages/extra.{en,lv}.json`
  and take precedence (`lib/i18n/core.ts`).
- Client data access goes through `@syllo/database` repositories with the browser Supabase
  client (RLS enforced). `lib/data/queries.ts` wraps `useQuery` so hydration never sees cached
  data the server HTML could not contain.

## 12. Monitoring and first-load JavaScript

- `instrumentation.ts` / `instrumentation-client.ts` start Sentry only when `NEXT_PUBLIC_SENTRY_DSN`
  is set (the browser SDK is a lazily loaded chunk, ≈0.3 KB on first load). `next.config.ts`
  applies `withSentryConfig` only in that case, so builds without a DSN do not depend on Sentry.
- `scripts/check-env.mjs` runs before `build`/`start`; it fails production builds
  (`VERCEL_ENV=production`) with missing required values or secrets in `NEXT_PUBLIC_*`, and only
  warns elsewhere. It never prints values.
- First-load JS (gzip, all chunks a route loads; Dec 2026, after lazy-loading markdown/KaTeX and
  the ⌘K palette): sign-in 342 KB, overview 531 KB, assignments 540 KB (was 668), assistant
  530 KB (was 658), study-materials/[id] 593 KB. The largest remaining shared cost is the i18n
  catalogue: both locales (≈73 KB gz) ship on every page; sending only the active locale from the
  server would remove about half of that (needs an English-fallback strategy in `lib/i18n/core.ts`).
