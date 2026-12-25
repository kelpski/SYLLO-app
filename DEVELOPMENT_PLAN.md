# Werloo — Development Plan

Phased roadmap. Status of each item lives in [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md).

## Phase 1 — Foundation
Monorepo, TypeScript, apps scaffolding, design system, Supabase schema + RLS + migrations,
authentication (email/password, Google, Apple, reset, verification, sign-out-everywhere,
account deletion), 8-step onboarding, i18n (en/lv), navigation, light/dark/system themes.

## Phase 2 — Core academic application
Home dashboard, subjects, tasks (views, details, subtasks), calendar (day/3-day/week/month/
agenda), manual events, priority engine, basic notifications, cross-device sync (Realtime).

## Phase 3 — Intelligent planning
Availability preferences, automatic scheduling, conflict detection, workload forecasting,
study sessions, smart rescheduling proposals (accept/undo), free-time predictor, explanations.

## Phase 4 — Artificial intelligence
Werloo AI assistant (streaming, tools, confirmations), NL task creation, Smart Import
(screenshots/PDF/text), import review, duplicate detection, recommendations.

## Phase 5 — Native mobile
iOS WidgetKit + Android Glance widgets, device calendar, push notifications, share extension,
offline cache + mutation queue, background sync, focus timer, Live Activities.

## Phase 6 — Study environment
Document library, flashcards (SM-2 style), practice tests, exam prep, revision plans, grades,
grade simulator, analytics, recovery mode, smart backpack.

## Phase 7 — Marketing website (`SYLLO-website`)
Cinematic scroll story, interactive demos (calendar, assistant, widgets), pricing, FAQ, legal
pages, SEO, reduced-motion.

## Phase 8 — Monetisation & launch readiness
Stripe + RevenueCat, entitlements, Sentry, privacy controls, security/perf/a11y testing,
EAS build config, deployment docs.

## Phase 9 — External school integrations
Official E-klase (only once authorised), Mykoob, Google Classroom, Teams, Moodle, Outlook.

## Execution strategy

Work is parallelised across agents that each **own distinct directories** to avoid conflicts:

| Wave | Workstream | Owns |
| --- | --- | --- |
| 1 | Database | `supabase/**`, `packages/database`, `docs/database` |
| 1 | Engines | `packages/planning-engine`, `packages/utils` |
| 1 | Design + i18n | `packages/design-tokens`, `packages/ui`, `packages/i18n` |
| 1 | AI + integrations | `packages/ai`, `packages/integrations`, `packages/notifications`, `docs/integrations` |
| 1 | Marketing | `SYLLO-website/**` |
| 2 | Web app + API | `apps/web`, `packages/api`, `packages/auth` |
| 2 | Mobile app | `apps/mobile` |

Shared rules: `pnpm install` is serialised with `flock /tmp/syllo-pnpm.lock`; only the
coordinator commits; every package exposes `typecheck` and (where logic exists) `test` scripts.

## Assumptions (documented)
- TypeScript 5.9.3 instead of 7.x for ecosystem compatibility.
- React 19.3.0 pinned across web and mobile (Expo SDK 58 requirement).
- The server API lives in the web app; mobile calls it with the Supabase access token.
- Docker is unavailable in the build environment, so DB tests run against a plain local
  PostgreSQL 16 with a minimal Supabase `auth` shim (`supabase/tests/shim.sql`).
- Prices (€4.99 / €39.99) and AI limits are configuration, not code constants.
