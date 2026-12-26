# Going live: a step-by-step checklist

Follow the steps in order. Each one says where to click, what to paste, and how to check that it
worked. `app.<domain>` means your app's address (for example `app.werloo.lv`) and `<domain>` the
marketing site's (for example `werloo.lv`). Keep a password manager open: every secret you create
goes there, and nowhere else (not in chat, email or git).

> **Honest status.** Nothing in this repository has run against a real Supabase project, a real
> OpenAI key, real payments or a real phone yet. Expect to fix small things during steps 12–14.
> Nothing here makes Werloo "compliant" or "certified": the legal items in step 13 need a lawyer.

**What you need before you start:** a domain, a credit card, an email address for the company,
and roughly two working days (Apple and Google reviews take longer; start step 10 early).

---

## 0. Before anything else: review the Free and Premium plans with the founder

The current split (26 Dec 2026) is a first version and **must be reviewed and confirmed before
launch**. Go through it together, change what's needed, and only then continue.

- Free: homework, tests and calendar in one place; scanning, pasting and typing tasks in;
  reminders; the next-test widget; 10 assistant messages a day; 10 AI imports a month; one
  study-help try a week; planning one week ahead.
- Premium (€4.99 a month or €39.99 a year): every widget, size and the lock screen; 150 assistant
  messages a day; up to 1,000 AI imports a month; study help every day; planning up to 4 weeks
  ahead; full insights.
- Check: is Free useful enough on its own? Is Premium clearly worth paying for? Are the prices
  right? Are the AI costs covered? Is E-klase sync free or Premium once it exists?
- The limits live in `packages/api/src/billing/plans.ts` (overridable with `AI_FREE_*` /
  `AI_PRO_*` environment variables). The website texts are in the website repository,
  `src/messages/en.ts` and `lv.ts` (pricing and FAQ).

## 1. Supabase (database, sign-in, file storage)

1. Go to <https://supabase.com> → **New project**.
   - **Region:** `eu-central-1` (Frankfurt), close to Latvia and inside the EU.
   - **Database password:** generate one, store it in the password manager.
   - Plan: Pro is recommended before real users (daily backups, no pausing).
2. Install the Supabase CLI on your computer (<https://supabase.com/docs/guides/cli>), then in a
   terminal inside the `SYLLO-app` folder:
   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>     # the ref is in the project URL
   supabase db push                                   # creates every table, policy, function and storage bucket
   ```
   `db push` never loads the demo data.
3. Mark the database as production (this blocks the demo seed forever). Dashboard → **SQL Editor** → run:
   ```sql
   insert into app_private.instance_settings (key, value) values ('environment', 'production');
   ```
   (Hosted Supabase refuses `alter database … set app.environment`; this table is the marker that works there.
   Check with `select app_private.is_production();` → `true`.)
4. **Check:** SQL Editor → `select count(*) from information_schema.tables where table_schema = 'public';`
   returns **52**. Storage → you see 4 private buckets: `imports`, `documents`, `attachments`, `avatars`.
   If they are missing, run `supabase db push` again and read its error.
5. Copy from **Project Settings → API** (you will paste them in step 6):
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / publishable key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` / secret key → `SUPABASE_SERVICE_ROLE_KEY` (**secret**: full database access)
6. **Authentication → URL Configuration**
   - Site URL: `https://app.<domain>`
   - Redirect URLs: `https://app.<domain>/auth/callback`, `https://app.<domain>/auth/confirm`,
     `werloo://auth/callback` (mobile). Add `http://localhost:3000/auth/callback` only on a separate
     development project, never on production.
7. **Authentication → Providers → Email:** enable sign-up, **Confirm email** on, minimum password
   length **10**, **Secure password change** on, and leaked-password protection if your plan has it.
8. **Authentication → Email Templates:** use the token-hash templates in
   `docs/deployment/web.md` §2 (they work when the link is opened on another device). Set up a
   custom SMTP sender (Authentication → SMTP) so mails come from your domain; Supabase's built-in
   sender is rate-limited and meant for testing.
9. **Google sign-in** (Google Cloud Console): follow `docs/deployment/web.md` §2 "Google". The
   OAuth consent screen needs your privacy-policy URL (`https://<domain>/lv/privacy`). Paste the
   client ID and secret into Supabase → Providers → Google.
10. **Apple sign-in** (Apple Developer, needs the paid membership): follow
    `docs/deployment/web.md` §2 "Apple". Put a calendar reminder 5 months out: the Apple client
    secret expires after 6 months and sign-in with Apple stops working when it does.

## 2. Secrets you generate yourself

Run these in a terminal and save each output in the password manager:

```bash
openssl rand -hex 32      # → CRON_SECRET
openssl rand -base64 32   # → INTEGRATION_TOKEN_ENCRYPTION_KEY (encrypts Google Calendar tokens)
openssl rand -hex 32      # → REVENUECAT_WEBHOOK_AUTH
openssl rand -hex 32      # → RATE_LIMIT_HASH_SECRET (optional; defaults to the service-role key)
```

Never change `INTEGRATION_TOKEN_ENCRYPTION_KEY` casually: stored calendar tokens become unreadable.
To rotate, move the old value to `INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS` and set a new one.

## 3. OpenAI (the assistant and AI study tools)

1. <https://platform.openai.com> → create an organisation for the company → **Billing**: add a card.
2. **Limits:** set a monthly budget (start low, e.g. €50) and an email alert at 50 % and 80 %.
   The app also enforces per-student daily limits (`AI_*` variables, see `docs/architecture/billing.md`).
3. **API keys** → create a *project* key restricted to that project → `OPENAI_API_KEY` (**secret**).
4. **Data controls:** check that API data is not used for training (the default for API usage)
   and note the retention period for the legal review in step 13.

## 4. Sentry (error monitoring; optional but recommended)

1. <https://sentry.io> → create an organisation, choose the **EU (Frankfurt)** data region.
2. Create a project of type **Next.js** named `werloo-web` (and later `werloo-mobile` for the app).
3. Project **Settings → Security & Privacy**: turn on **Data Scrubber**, **Use Default Scrubbers**,
   and **Prevent Storing of IP Addresses**. The app already scrubs events before sending
   (`apps/web/lib/monitoring/scrub.ts`: no request bodies, cookies, query strings, emails,
   prompts, task titles; user ids are hashed); this is the second layer.
4. Copy the **DSN** → `NEXT_PUBLIC_SENTRY_DSN` (public by design).
5. For readable stack traces: **Settings → Auth Tokens** → create a token with *project:releases*
   and *org:read* → `SENTRY_AUTH_TOKEN` (**secret**), plus `SENTRY_ORG` and `SENTRY_PROJECT`.
   Source maps are uploaded at build time and then deleted from the output, so they are never served.
6. Session replay is deliberately not enabled (users are minors). Do not turn it on.

## 5. Stripe (web payments; skip until you sell Pro on the web)

1. <https://dashboard.stripe.com> → activate the account (company details, bank account).
   Do everything below first in **Test mode**, then repeat in **Live mode**.
2. **Product catalogue → Add product** "Werloo Pro" with two recurring prices in EUR:
   €4.99 / month and €39.99 / year (or your prices; then also set `BILLING_PRO_MONTHLY_EUR` /
   `BILLING_PRO_YEARLY_EUR` so the app shows the same numbers). Copy the two price ids
   (`price_…`) → `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY`.
3. **Settings → Billing → Customer portal:** allow cancelling, updating the payment method and
   switching between the two prices.
4. **Developers → Webhooks → Add endpoint:** `https://app.<domain>/api/v1/webhooks/stripe`,
   events: `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`,
   `invoice.payment_failed`. Copy the **signing secret** (`whsec_…`) → `STRIPE_WEBHOOK_SECRET`.
5. **Developers → API keys:** secret key → `STRIPE_SECRET_KEY` (**secret**; `sk_live_…` in production).
6. Turn on **Stripe Tax** if a tax adviser tells you to (VAT on digital services in the EU).

## 6. Vercel (hosting the web app and the API)

1. <https://vercel.com> → **Add New → Project** → import the `SYLLO-app` GitHub repository.
   - **Root Directory:** `apps/web` · Framework: Next.js · Install command:
     `pnpm install --frozen-lockfile` · Build command: `pnpm build`.
   - **Region** (Settings → Functions): `fra1` (Frankfurt).
2. **Settings → Environment Variables.** Add these for **Production** (and, with a *separate*
   Supabase project, for Preview). "Secret" means: never prefix it with `NEXT_PUBLIC_`, never paste
   it anywhere public. The build runs `scripts/check-env.mjs`, which stops a production build that
   is missing a required value or exposes a secret through `NEXT_PUBLIC_*` (it prints only names,
   never values). Run it yourself with `pnpm --filter @syllo/web check-env`.

   | Variable | Required | Kind | Where it comes from |
   | --- | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | **yes** | public | step 1.5 |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **yes** | public | step 1.5 (anon / publishable key) |
   | `SUPABASE_SERVICE_ROLE_KEY` | **yes** | **secret** | step 1.5 |
   | `APP_WEB_URL` | **yes** | public | `https://app.<domain>` |
   | `APP_MARKETING_URL` | **yes** | public | `https://<domain>` (legal pages live there) |
   | `CRON_SECRET` | **yes** | **secret** | step 2 |
   | `OPENAI_API_KEY` | for AI | **secret** | step 3 |
   | `OPENAI_BASE_URL`, `OPENAI_TEXT_MODEL`, `OPENAI_VISION_MODEL`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_REASONING_EFFORT` | no | config | defaults are in `packages/ai/src/config.ts` |
   | `AI_FREE_DAILY_MESSAGES`, `AI_PRO_DAILY_MESSAGES`, `AI_FREE_MONTHLY_IMPORTS`, `AI_PRO_MONTHLY_IMPORTS`, `AI_FREE_DAILY_GENERATIONS`, `AI_PRO_DAILY_GENERATIONS`, `AI_MAX_OUTPUT_TOKENS`, `AI_MAX_TOOL_ITERATIONS`, `AI_MAX_RETRIES`, `AI_REQUEST_TIMEOUT_MS` | no | config | limits; defaults in `docs/architecture/billing.md` |
   | `INTEGRATION_TOKEN_ENCRYPTION_KEY` (+ `_ID`, `_PREVIOUS`, `_PREVIOUS_ID`) | for Google Calendar | **secret** | step 2 |
   | `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` | for Google Calendar | id public / secret **secret** | Google Cloud OAuth client; redirect URI `https://app.<domain>/api/v1/integrations/google/callback`. Needs Google's OAuth verification for the calendar scope before the public can use it. |
   | `GOOGLE_CALENDAR_WRITE_ENABLED`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`, `MICROSOFT_CALENDAR_WRITE_ENABLED`, `EKLASE_*` | no | — | leave unset: these integrations are not ready (honest "unavailable" in the app) |
   | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | for web payments | **secret** | step 5 |
   | `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY` | for web payments | config | step 5 |
   | `BILLING_GRACE_DAYS`, `BILLING_PRO_MONTHLY_EUR`, `BILLING_PRO_YEARLY_EUR` | no | config | defaults 7 / 4.99 / 39.99 |
   | `REVENUECAT_WEBHOOK_AUTH` | for app-store purchases | **secret** | step 2 → also pasted in RevenueCat (step 9) |
   | `REVENUECAT_SECRET_API_KEY` | recommended with app-store purchases | **secret** | RevenueCat → Project settings → API keys → **secret** key (`sk_…`). Lets account deletion delete the RevenueCat subscriber; without it the record stays at RevenueCat and a `requires_configuration` line is logged. |
   | `REVENUECAT_EVENT_MAX_AGE_HOURS` | no | config | replay window for RevenueCat webhooks (default 72) |
   | `EXPO_ACCESS_TOKEN` | for push | **secret** | Expo → Account settings → Access tokens (step 10) |
   | `EXPO_PUSH_SECURITY_ENABLED` | no | config | `true` if you enable enhanced push security in Expo |
   | `NEXT_PUBLIC_SENTRY_DSN` | recommended | public | step 4 (Sentry is off without it) |
   | `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | no | public | e.g. `production` (defaults to the Vercel environment) |
   | `NEXT_PUBLIC_SENTRY_ERROR_SAMPLE_RATE`, `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | no | public | 0–1; defaults 1 (errors) and 0 (no performance tracing) |
   | `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | no | token **secret** | step 4.5 (source maps) |
   | `RATE_LIMIT_HASH_SECRET` | no | **secret** | step 2; HMAC key for stored rate-limit digests |
   | `SYLLO_RATE_LIMIT_STORE` | no | — | leave unset (shared Postgres limiter). `memory` only for debugging. |
   | `SYLLO_DEMO_MODE`, `SYLLO_DEMO_EMAIL`, `SYLLO_DEMO_PASSWORD` | **never in production** | — | ignored when `NODE_ENV=production` anyway |

   Vercel sets `VERCEL_URL`, `VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA` itself.
3. **Deploy.** The build log starts with "Werloo env check (production)". Fix every ✗ line.
4. **Crons.** The daily purge (`/api/v1/cron/purge`, 03:17 UTC) runs on Vercel via
   `apps/web/vercel.json`; Vercel sends `CRON_SECRET` itself. The 15-minute notifications job
   runs on **Supabase pg_cron**, because the Vercel Hobby plan only allows daily crons. Set-up
   (done for the current project): Database → Extensions → enable `pg_cron` and `pg_net`, store
   the same value as `CRON_SECRET` in Vault under the name `syllo_cron_secret`
   (`select vault.create_secret('<value>', 'syllo_cron_secret');`), then:
   ```sql
   select cron.schedule('syllo-notifications', '*/15 * * * *', $job$
     select net.http_post(
       url := 'https://<web-app-domain>/api/v1/cron/notifications',
       headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
         (select decrypted_secret from vault.decrypted_secrets where name = 'syllo_cron_secret')),
       body := '{}'::jsonb, timeout_milliseconds := 55000);
   $job$);
   ```
   Check runs with `select * from cron.job_run_details order by start_time desc limit 5;` and
   responses with `select status_code, created from net._http_response order by created desc limit 5;`.
   If you rotate `CRON_SECRET`, update the Vault secret too (`vault.update_secret`).
   On Vercel Pro you can move the job back into `vercel.json` and unschedule it here
   (`select cron.unschedule('syllo-notifications');`).
5. **Upload size limit.** Vercel functions accept request bodies up to about 4.5 MB. The app
   sends files over ~3.5 MB straight to Supabase Storage (`POST /api/v1/uploads`, see
   `docs/architecture/api.md` → "Uploads"), so nothing to configure; just make sure the storage
   buckets from step 1.4 exist. Unclaimed staged uploads are deleted by the daily purge cron.

## 7. Custom domain `app.<domain>`

1. Vercel → Project → **Settings → Domains** → add `app.<domain>`.
2. At your domain registrar's DNS: `CNAME app → cname.vercel-dns.com`. Wait until Vercel shows
   "Valid configuration" (minutes to a few hours). HTTPS is automatic.
3. Make sure `APP_WEB_URL=https://app.<domain>` (step 6) and the Supabase Site URL / redirect URLs
   (step 1.6) use exactly this address, then redeploy.

## 8. Marketing site (`SYLLO-website`)

It is live today on GitHub Pages at <https://kelpski.github.io/SYLLO-website/>, and its
"Sign in" / "Get started" buttons point at `NEXT_PUBLIC_APP_URL` (default `http://localhost:3000`).

1. In the `SYLLO-website` folder, rebuild with the real app address:
   ```bash
   NEXT_PUBLIC_APP_URL=https://app.<domain> \
   PAGES_BASE_PATH=/SYLLO-website SITE_URL=https://kelpski.github.io/SYLLO-website \
     bash scripts/build-pages.sh
   ```
   and publish `out-pages/` to the `gh-pages` branch as before.
2. Better: give it its own domain. Either deploy `SYLLO-website` as a second Vercel project
   (root directory = repository root, env `NEXT_PUBLIC_APP_URL=https://app.<domain>`,
   `NEXT_PUBLIC_SITE_URL=https://<domain>`) and add `<domain>` to it, or point a custom domain at
   GitHub Pages (then build with `PAGES_BASE_PATH=` empty and `SITE_URL=https://<domain>`).
3. **Check:** on the marketing site, "Sign in" opens `https://app.<domain>/sign-in`, and the app's
   Terms / Privacy links open `https://<domain>/lv/terms` and `/lv/privacy`.

## 9. App stores and RevenueCat (in-app purchases)

1. **Apple:** App Store Connect → My Apps → **New App** (bundle id `app.syllo.mobile`). Under
   **Subscriptions** create a group "Werloo Pro" with two auto-renewable products, e.g.
   `syllo_pro_monthly` and `syllo_pro_yearly`, priced like the web. Fill in the paid-apps
   agreement, tax and banking (required before any purchase works).
2. **Google:** Play Console → **Create app** (package `app.syllo.mobile`) → Monetise →
   **Subscriptions**: the same two products. Create a service account for RevenueCat
   (RevenueCat's docs walk you through it).
3. **RevenueCat:** <https://app.revenuecat.com> → new project → add the iOS app (App Store
   Connect API key / in-app purchase key) and the Android app (service-account JSON).
   - Create the entitlement **`pro`** and attach all four store products to it; create an
     offering "default" with monthly and yearly packages.
   - **Integrations → Webhooks:** URL `https://app.<domain>/api/v1/webhooks/revenuecat`,
     Authorization header = the `REVENUECAT_WEBHOOK_AUTH` value from step 2.
   - **Project settings → API keys:** create a **secret** API key → `REVENUECAT_SECRET_API_KEY`
     in Vercel (used only to delete a student's RevenueCat record when they delete their account).
   - Copy the public SDK keys → `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` (step 10).
4. **Check:** RevenueCat → webhook → "Send test event" returns 200 (the app ignores TEST events).

## 10. Mobile builds (Expo / EAS) and push notifications

Details are in `docs/deployment/mobile.md`. In short:

1. `npm i -g eas-cli && eas login && cd apps/mobile && eas init` → note `EAS_PROJECT_ID`.
2. Set the public values as EAS environment variables (`eas env:create`) for `preview` and
   `production`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
   `EXPO_PUBLIC_API_URL=https://app.<domain>`, `EXPO_PUBLIC_MARKETING_URL=https://<domain>`,
   the two RevenueCat keys, and (when the mobile Sentry setup lands) `EXPO_PUBLIC_SENTRY_DSN`.
3. **Push credentials:** iOS — `eas credentials` creates the APNs key for you. Android — upload
   the FCM V1 service-account key in the Expo dashboard (Project → Credentials). Then create an
   Expo access token (Account → Access tokens) → `EXPO_ACCESS_TOKEN` in Vercel.
4. `eas build --profile preview --platform all`, install on real phones (TestFlight / internal
   testing) and go through step 14 on the phone too. Only then `--profile production` and
   `eas submit`.

## 11. Before inviting anyone: security switches

- [ ] Supabase redirect URLs contain only your production hosts (+ `werloo://auth/callback`).
- [ ] `SYLLO_DEMO_MODE` is not set in Vercel.
- [ ] Supabase → Database → **Backups**: daily backups on; Point-in-time recovery if affordable.
- [ ] Supabase → Auth → **Rate limits**: keep the defaults or lower; enable CAPTCHA (hCaptcha /
      Turnstile) on sign-up if you see abuse.
- [ ] Supabase → **Advisors → Security**: no errors.
- [ ] Sentry scrubbing switches on (step 4.3).
- [ ] OpenAI budget alert set (step 3.2).
- [ ] Read the open items in `docs/security/review-2026-12.md` and decide which must be fixed first.

## 12. Smoke test after every production deploy

From any terminal (replace the address; add a test student's access token for the second part):

```bash
APP=https://app.<domain>

# 1. Health: every service you configured says "configured".
curl -s $APP/api/v1/health | python3 -m json.tool

# 2. Security headers are present.
curl -sI $APP/sign-in | grep -iE 'content-security-policy|strict-transport-security|x-frame-options'

# 3. Protected API refuses anonymous callers (expect 401).
curl -s -o /dev/null -w '%{http_code}\n' $APP/api/v1/me

# 4. Cron refuses a wrong secret (expect 401) and accepts the right one (expect 200).
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Authorization: Bearer wrong' $APP/api/v1/cron/purge
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "Authorization: Bearer $CRON_SECRET" $APP/api/v1/cron/purge

# 5. Webhooks refuse unsigned events (expect 401).
curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' $APP/api/v1/webhooks/stripe
curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' $APP/api/v1/webhooks/revenuecat

# 6. Shared rate limiter works: the 4th export within 10 minutes is refused (expect 200 200 200 429).
for i in 1 2 3 4; do curl -s -o /dev/null -w '%{http_code} ' -H "Authorization: Bearer $STUDENT_TOKEN" $APP/api/v1/account/export; done; echo
```

Then by hand, with a fresh test account (in both Latvian and English):
sign up → confirm email → onboarding → add a subject and a homework task → see it on Overview →
Smart Import a small screenshot → ask the assistant one question → (Stripe test mode) buy Pro
with card `4242 4242 4242 4242` and see Pro unlock → cancel in the portal → export your data
(Settings → Privacy) → delete the account and check in Supabase that the user and their files are gone.
In Sentry, trigger nothing on purpose; just confirm that any event that arrived shows no email,
no task titles and a hashed user id.

## 13. Legal review (before real students)

Not optional. Bring these to a lawyer who knows GDPR and Latvian law (list from
`docs/IMPLEMENTATION_STATUS.md` → "Items requiring legal review"):

- [ ] Lawful basis for processing minors' educational data (GDPR Art. 6 and 8; Latvia's digital
      consent age is 13). The app blocks under-13s and has no parental-consent flow.
- [ ] Privacy Policy, Terms, Cookie Policy and subscription terms (drafts on the marketing site).
- [ ] Data processing agreements with every processor: Supabase, Vercel, OpenAI, Stripe,
      RevenueCat, Apple, Google, Expo, Sentry. Note each one's data region and retention
      (OpenAI keeps API data for abuse monitoring; Sentry keeps events for its plan's period).
- [ ] Retention after account deletion: the app deletes the Stripe customer and (with
      `REVENUECAT_SECRET_API_KEY`) the RevenueCat subscriber; Stripe keeps invoices/payments it must
      keep by law, and App Store / Play purchases stay with Apple/Google.
- [ ] Whether the raw payment webhook log (`billing_events`) belongs in data exports.
- [ ] A DPIA (data protection impact assessment) is likely required for AI processing of
      children's data. Also check the EU AI Act obligations for an AI tool used in education.
- [ ] Any school-integration agreement (E-klase, Mykoob) before enabling sync.
- [ ] Native Latvian review of all app and site copy.

## 14. Launch day

- [ ] Steps 1–13 done; smoke test (step 12) green on production.
- [ ] Someone watches Sentry, Vercel logs and the OpenAI usage page for the first days.
- [ ] You know how to roll back: Vercel → Deployments → previous deployment → **Promote to production**.
- [ ] Database changes are forward-only: never edit an applied migration; add a new one.
