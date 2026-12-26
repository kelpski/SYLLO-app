# Billing, plans and entitlements

User-facing name of the paid plan: **Premium** (en/lv; "Premium plāns" in Latvian). The
internal plan key stays `pro` and entitlement ids are unchanged (no migration).

Source of truth: `packages/api/src/billing/plans.ts` (import from `@syllo/api/plans`, which is
safe to use on the client). Web, mobile and the marketing site mirror `PLAN_FEATURES`; the
server enforces entitlements and never trusts client state.

**Rule:** core organisation never needs Pro. That covers tasks, calendar and timetable, Smart Import,
basic automatic planning, priorities, reminders and basic stats.

## Plans

| | Free | Pro |
|---|---|---|
| Price | €0 | €4.99 / month or €39.99 / year (33% saving). Defaults; set them with `BILLING_PRO_MONTHLY_EUR` / `BILLING_PRO_YEARLY_EUR`. Checkout charges the Stripe / App Store price. |
| Assistant messages / day | 10 (`AI_FREE_DAILY_MESSAGES`) | 150 (`AI_PRO_DAILY_MESSAGES`) |
| AI imports / month | 10 (`AI_FREE_MONTHLY_IMPORTS`) | 1,000 fair use (`AI_PRO_MONTHLY_IMPORTS`) |
| AI study generations (flashcards, practice tests, revision plans) | 1 per rolling 7 days (`AI_FREE_WEEKLY_GENERATIONS`, `AI_FREE_DAILY_GENERATIONS`) | 40 / day (`AI_PRO_DAILY_GENERATIONS`; weekly 280 `AI_PRO_WEEKLY_GENERATIONS`) |
| Home-screen widgets | Deadlines widget showing only the next test (`widgets.basic`) | all widgets, sizes and lock screen (`widgets.premium`) |
| Planner horizon | 7 days | 28 days |
| Workload forecast | 14 days | 56 days |

## Feature table (`PLAN_FEATURES`)

| id | Free | Pro | Entitlement checked by the server |
|---|---|---|---|
| tasks (unlimited manual tasks, tests, deadlines) | ✓ | ✓ | — |
| calendar (timetable, personal calendar, ICS/Google) | ✓ | ✓ | — |
| imports (manual, pasted text, PDF text, .ics) | ✓, plus 10 AI imports / month | up to 1,000 AI imports / month (fair use; never called "unlimited") | — (usage limit) |
| priority (automatic priorities) | basic | advanced | — |
| reminders | ✓ | ✓ | — |
| widgets | next-test Deadlines widget | every widget | `widgets.premium` (also `/billing/status` → `widgets: true`); Free snapshot sets `freeNextTest` |
| stats | basic | advanced analytics | `analytics.advanced` (`GET /insights`) |
| assistant | daily limit | higher limit | `ai.extended` (usage limit) |
| studyTools (AI flashcards) | 1 try / week (usage limit) | ✓ | usage limit on `POST /study/flashcards/generate`; cards from a document need `documents.analysis`; assistant `generateFlashcards` still needs `flashcards.advanced` |
| autoScheduling | 7-day horizon | 28-day horizon | `scheduling.advanced` (`POST /planning/proposals` with `horizonDays > 7`, AI planning tools) |
| workloadForecast | 14 days | 56 days | `workload.advanced` (`GET /planning/workload` for ranges > 14 days) |
| examPrep (personalised revision plans) | 1 try / week (shared study allowance) | ✓ | usage limit on `POST /study/plans/generate` |
| practiceTests | 1 try / week (shared study allowance) | ✓ | usage limit on `POST /study/quizzes/generate`; AI grading of open answers (`/evaluate`) and assistant `generateQuiz` need `practice_tests` |
| documentAnalysis (summaries, Q&A, flashcards from a document) | — | ✓ | `documents.analysis` (`POST /documents/{id}/summary`, `/documents/ask`, flashcards with `documentId`) |
| gradeSimulation | — | ✓ | `grades.simulation`. The simulator is client-only today and stores nothing; it must be gated server-side as soon as simulated grades are persisted. |
| durationEstimates | typical time | personalised from the student's history | `durations.personalised` (`POST /tasks/{id}/ai` estimate) |

Free entitlement keys are always granted and never stored. The Pro keys are written to
`subscription_entitlements`: one row per key per provider (`stripe`, `revenuecat`, `manual`),
including the umbrella key `pro`.

## How entitlements are computed

- A student is Pro if **any** subscription grants it. On every billing event the server
  recomputes the grants from all of that user's subscriptions, per provider, so a Stripe expiry
  never removes Pro that the App Store granted (and the other way round).
- Access lasts until:
  - **active / trialing:** the period end;
  - **canceled with `cancel_at_period_end`:** the period end;
  - **past_due:** the grace end (`BILLING_GRACE_DAYS`, default 7, or the store's own grace period);
  - **expired / ended:** no access.

  The `expires_at` of each grant is set to that time, so `has_entitlement()` and
  `requireEntitlement()` stop granting on time even if no further webhook arrives.
- `requireEntitlement(ctx, key)` throws `subscription_required` (HTTP 402, `details.entitlement`).
  The web shows a calm upgrade card (`ProUpgradeCard`).
- Free users who hit an AI limit get `subscription_required` without `details.entitlement`; the
  web shows `ProUpgradeCard limit` in the assistant, Smart Import and task AI help. Task
  "explain" and "break into steps" count as assistant messages, not study generations.
- Usage limits use `planLimits(env)` from the plan config. They are the same numbers that
  `/billing/status` reports.

## Providers

- **Stripe (web):**
  - `POST /billing/checkout` creates or reuses the customer (`billing_customers`) and a Checkout
    session with `client_reference_id = user id` and `subscription_data.metadata.user_id`.
  - `POST /billing/portal` opens the Billing Portal (cancel, update card, switch plan).
  - `POST /webhooks/stripe` verifies the `Stripe-Signature` on the raw body (5-minute tolerance)
    and dedupes through `billing_events`. It handles:
    - `checkout.session.completed` (retrieves the subscription);
    - `customer.subscription.created/updated/deleted/paused/resumed`;
    - `invoice.payment_failed` (past_due plus grace);
    - `invoice.paid` (active again, refreshed from Stripe).
  - Out-of-order safety: `subscriptions.provider_event_at` keeps the `created` time of the newest
    event applied; older events are ignored.
- **RevenueCat (iOS/Android):**
  - `POST /webhooks/revenuecat` requires `Authorization` to equal `REVENUECAT_WEBHOOK_AUTH`.
    `app_user_id` must be the Supabase user id; anonymous RevenueCat ids are ignored.
  - Handled events:
    - INITIAL_PURCHASE, RENEWAL, UNCANCELLATION, PRODUCT_CHANGE, NON_RENEWING_PURCHASE: active (trialing for trials);
    - CANCELLATION: access until expiry;
    - BILLING_ISSUE: past_due until the store's grace end;
    - EXPIRATION: expired;
    - TRANSFER: subscriptions move to the new user, and both users are recomputed;
    - SUBSCRIBER_ALIAS and TEST: ignored.
  - Ordering uses `event_timestamp_ms`.
- **Errors:** without the provider env, routes return `requires_configuration` (never a fake
  success). A processing error marks the ledger row `failed` and returns 503, so the provider retries.

## Where the marketing site differs (`SYLLO-website`, `src/messages/*.ts` → `pricing`)

| Marketing copy | Plan config | Action |
|---|---|---|
| Free: "Automatic study planning" | Free has basic planning (7-day horizon); advanced auto-scheduling is Pro | Change to "Automatic study planning for the week ahead". Add "Longer-range planning" to Pro. |
| Free: "Study tools from your materials — Try a few" | Free gets limited AI flashcards only. Practice tests and document summaries/Q&A are Pro-only. | Change to "AI flashcards (daily limit)". Move practice tests and document tools to Pro only. |
| Pro: "Priority support" | Not a plan feature (no entitlement, no support tiering) | Remove, or add a real support process first. |
| Compare: "Insights and grade tracking — Basic / Detailed" | Grade tracking is free; learning-pattern insights and grade simulations are Pro | "Grade tracking: Included / Included"; "Insights and grade simulations: Basic / Advanced". |
| Prices €4.99 / €39.99, "Save {percent}%" (computed) | Same defaults and the same formula (`yearlySavingPercent`) | OK. Keep the env and the Stripe / App Store prices equal. |
