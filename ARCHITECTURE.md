# Werloo — Architecture

> "Your school week, in one place." This document is the source of truth for how the Werloo ecosystem is put
> together. Update it whenever a structural decision changes.

## 1. Repositories

| Repository       | Contents                                                                 |
| ---------------- | ------------------------------------------------------------------------ |
| `SYLLO-app`      | Turborepo + pnpm monorepo: web app, mobile app, shared packages, Supabase |
| `SYLLO-website`  | Public marketing website (Next.js), deployed independently               |

**Assumption:** the brief describes `/apps/marketing` inside the monorepo, but two repositories
were provided. The marketing site lives in `SYLLO-website` so it can be deployed and iterated
on separately. It vendors a copy of the design tokens (`src/design-tokens.ts`) that must be kept
in sync with `packages/design-tokens` (a short note sits at the top of that file).

## 2. Monorepo layout (`SYLLO-app`)

```
apps/
  web/          Next.js 16 (App Router) desktop-first web app + the server API (/api/v1/*)
  mobile/       Expo (SDK 58) + Expo Router native app for iOS and Android, with native widgets
packages/
  config/       Shared tsconfig presets
  types/        Canonical domain enums + Zod schemas shared everywhere
  database/     Typed Supabase Database definitions + typed client factories + repositories
  design-tokens/ Colours, typography, radii, spacing, motion (platform-agnostic TS)
  ui/           Web React component library (shadcn-style, Tailwind v4)
  i18n/         Translation catalogues (en, lv), formatting helpers (dates, plurals)
  utils/        Date/time helpers (Europe/Riga, date-only deadlines, DST-safe maths)
  planning-engine/ Deterministic priority engine, scheduler, workload forecasting,
                grade calculations, spaced repetition, duplicate detection
  ai/           Server-side AI abstraction (OpenAI), structured outputs, tool definitions,
                NL task parsing, Smart Import extraction, prompt-injection safeguards
  api/          Framework-agnostic server service layer (used by apps/web route handlers)
  auth/         Shared auth helpers (session validation, provider config, age gating)
  integrations/ School + calendar provider interfaces (E-klase flag-gated, ICS, Google, Outlook)
  notifications/ Notification planning (quiet hours, dedupe, grouping, cancellation)
supabase/
  migrations/   SQL migrations (schema, RLS, indexes, triggers, storage buckets)
  seed/         Development-only demo data (fictional Latvian student)
  tests/        RLS / cross-user isolation tests run against a local PostgreSQL
  functions/    Reserved for Supabase Edge Functions (scheduled jobs) — see §6
docs/           architecture, database, integrations, deployment
```

All packages are consumed **as TypeScript source** (`"exports": { ".": "./src/index.ts" }`).
Next.js uses `transpilePackages`; Metro compiles TS natively. No package build step is needed.

## 3. Key decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Language | TypeScript 5.9 strict | TS 7 (native) is very new; 5.9 is what Next, Expo and ESLint tooling support best today |
| Backend | Supabase (Postgres, Auth, Storage, Realtime) | One auth/session system for all three products |
| Server API | Next.js route handlers in `apps/web` under `/api/v1/*`, logic in `packages/api` | Reuses TS packages (planning engine, AI) directly; mobile calls the same API with a bearer token. Logic stays framework-agnostic so it can move to edge functions later |
| Data access from clients | Supabase JS directly for simple CRUD (protected by RLS) + `/api/v1` for anything privileged (AI, imports, billing, account deletion) | RLS is the security boundary; server holds secrets |
| Priority & scheduling | Deterministic pure functions in `packages/planning-engine` | Explainable, testable; AI never decides priority |
| AI | OpenAI behind `packages/ai` `AiProvider` interface | Provider swappable; keys server-side only |
| Time | UTC `timestamptz` for instants, `date` for date-only deadlines, IANA tz per user | Avoids deadline drift across DST/timezones |
| i18n | Catalogues in `packages/i18n` (ICU-style plurals); `next-intl` on web, `i18next` on mobile | All user-facing strings in translation files |
| Styling | Tailwind v4 (web), NativeWind (mobile), tokens from `packages/design-tokens` | One visual language, platform-appropriate components |
| Payments | Stripe (web), RevenueCat (mobile) → both write `subscriptions`/`subscription_entitlements` via webhooks | Server-side entitlement enforcement |

## 4. Shared domain contract

Enum values live in `packages/types/src/enums.ts` and are mirrored 1:1 by PostgreSQL enums.
Key enums: `task_type`, `task_status`, `priority_level`, `task_source`, `event_type`,
`study_session_status`, `grading_system`, `notification_category`.

**Priority vs scheduling:** `tasks.priority_level` is computed by the priority engine (with
optional `manual_priority` override). Whether a task has study sessions is a separate concern.

**Teacher instructions are immutable source data:** `tasks.original_instructions` is never
rewritten by AI; AI output goes to `tasks.ai_summary` / `ai_suggested_steps`.

**Date-only deadlines:** `tasks.due_date date` + optional `tasks.due_time time` interpreted in
the user's timezone. Convert to an instant only at computation time via `packages/utils`.

## 5. Security model

- Row Level Security on every user-owned table: `user_id = auth.uid()`.
- Child tables (subtasks, attachments, flashcards, …) carry `user_id` too, so policies stay
  simple and indexable; a trigger/constraint ensures it matches the parent.
- Service-role key is used only inside `apps/web` server code (`server-only` modules).
- AI tool execution re-validates ownership server-side; destructive/bulk tools return a
  *preview* and require an explicit confirmation token (`ai_action_logs`).
- Imported text (screenshots, PDFs, pasted text) is wrapped as untrusted data in prompts and
  can never trigger tool calls on its own.
- Private storage buckets; short-lived signed URLs; uploads deleted after import by default.
- No third-party school passwords are ever collected.

## 6. Server-side jobs

Scheduled work (notification dispatch, reminder cleanup, weekly report, retention purge) is
exposed as authenticated cron endpoints in `apps/web` (`/api/v1/cron/*`, protected by
`CRON_SECRET`) and can be triggered by Vercel Cron or Supabase `pg_cron` + `pg_net`.

## 7. Integrations availability

Every provider implements an interface in `packages/integrations` and reports an
`IntegrationAvailability` (`available` | `requires_configuration` | `planned` | `unavailable`).
E-klase is behind `EKLASE_INTEGRATION_ENABLED` and ships **unavailable** until official access
exists; the UI then offers screenshot/text/PDF import instead.

## 8. Demo mode

`SYLLO_DEMO_MODE=true` (development only) enables a demo sign-in that loads the fictional
student from `supabase/seed`. Demo data is tagged with `profiles.is_demo = true` and is never
created in production (`NODE_ENV=production` refuses to seed).
