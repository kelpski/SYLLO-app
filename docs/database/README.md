# Zerrlo database

PostgreSQL on Supabase (Auth, Storage, Realtime). The schema lives in
`supabase/migrations`, the development demo data in `supabase/seed`, the RLS and
behaviour tests in `supabase/tests`, and the typed TypeScript access layer in
`packages/database` (`@syllo/database`).

## Conventions

| Rule | Detail |
| --- | --- |
| Primary keys | `uuid default gen_random_uuid()`; 1:1 tables (`profiles`, `user_preferences`) use `user_id` as PK |
| Ownership | Every user-owned table, child tables included, has `user_id uuid not null references auth.users on delete cascade` (default `auth.uid()` where clients insert) |
| Timestamps | `created_at` / `updated_at` are `timestamptz` (UTC instants); `touch_row()` maintains `updated_at` and keeps `created_at` immutable |
| Sync version | `version integer`, incremented on every update. Clients do optimistic concurrency with `.eq('version', n)` (`updateTask(..., { expectedVersion })`) |
| Date-only values | Deadlines are `tasks.due_date date` + optional `due_time time`, read in the student's IANA timezone (`profiles.timezone`, default `Europe/Riga`). Never stored as instants |
| Soft deletion | `deleted_at` on `tasks`, `calendar_events`, `study_sessions`, `documents`, `subjects`, `flashcard_decks`, `ai_conversations`; hard-deleted after 30 days by `purge_expired_data()` |
| Enums | PostgreSQL enums mirror `packages/types/src/enums.ts` 1:1 (test `01_schema.sql` guards the most important ones) |

## Domains (52 tables)

```
Accounts        profiles ─ user_preferences ─ notification_preferences ─ consent_records
                feedback ─ audit_logs ─ device_tokens
Academic        academic_terms ─< subjects ─< assessments
                subjects ─< school_lessons (weekly timetable, ISO weekday + local times)
Tasks           tasks ─< task_subtasks, task_attachments, task_dependencies,
                         task_history (trigger-written diff log), task_sources (provenance)
                tasks >─ subjects, assessments; tasks.recurrence_parent_id → tasks
Calendar        calendar_connections ─< calendar_events (external mirror, unique per connection)
                recurring_events (RRULE series, local time + tz) ─< calendar_events (overrides/cancellations)
                availability_rules (available / sleep / preferred windows per weekday)
Planning        study_plans ─< study_plan_versions ─< study_sessions >─ tasks
                packing_items (smart backpack)
Grades          grades, grade_weights, academic_goals (1–10 Latvian scale + other systems)
Study tools     folders ─< documents ─< document_chunks (FTS 'simple', optional pgvector embedding)
                flashcard_decks ─< flashcards ─< flashcard_reviews (SM-2 state on the card)
                quizzes ─< quiz_questions; quiz_attempts ─< quiz_answers
AI              ai_conversations ─< ai_messages; ai_action_logs (preview → confirm → execute → undo)
                ai_usage (per user, per local day, per kind)
Imports         import_batches (content_hash for re-import detection) ─< import_candidates
Integrations    school_connections (no passwords, opaque token references) ─< sync_logs
Notifications   notifications (dedupe_key per user)
Billing         subscriptions ─< subscription_entitlements; billing_events (webhook ledger); billing_customers
Server-only     rate_limit_buckets (shared rate-limit windows; HMAC key digests only)
```

Key task columns: `original_instructions` (teacher text, immutable once set for
clients), `ai_summary` / `ai_suggested_steps` (AI output), `priority_level` /
`priority_score` / `priority_explanation` (computed by `packages/planning-engine`),
`manual_priority` (override), `locked_fields` (fields the student edited; import
reconciliation must not overwrite them), `source` + `source_external_id` (unique per
user), `idempotency_key` (unique per user; retried offline creates are no-ops).

## Security model (RLS)

* RLS is enabled on **every** table. Policies are owner-only:
  `user_id = (select auth.uid())`, granted `to authenticated`. The `(select …)` form
  makes Postgres evaluate `auth.uid()` once per statement.
* Table privileges match the policies exactly (migration `0008` builds both from one
  access matrix and fails if a table is not classified). `anon` has no table access.

| Client access | Tables |
| --- | --- |
| Full CRUD | subjects, tasks + children, calendar_events, recurring_events, school_lessons, availability_rules, study_*, packing_items, grades, grade_weights, academic_goals, folders, documents, document_chunks, flashcard_*, quiz_*, ai_conversations, import_batches, import_candidates, notification_preferences, device_tokens, academic_terms, assessments |
| Select / insert / update | profiles, user_preferences (removed only with the account) |
| Select / update / delete | notifications (server creates) |
| Select / delete | ai_messages, calendar_connections, school_connections (server writes) |
| Select / insert | consent_records, feedback (append-only) |
| Select only | task_history, ai_action_logs, ai_usage, sync_logs, audit_logs, subscriptions, subscription_entitlements |
| None (service role only) | billing_events, rate_limit_buckets |

* `service_role` (server code in `apps/web` only) bypasses RLS.
* **Ownership guard:** `enforce_same_owner()` triggers reject child rows whose parent
  (task, subject, deck, conversation, …) belongs to another user, so a leaked id can
  never be used to attach data to someone else's rows. Clients also cannot change
  `user_id`.
* **Immutable teacher instructions:** `tasks_before_write()` rejects any client change
  to `original_instructions` once it is non-null. Privileged roles (re-import) may
  change it; the change is logged in `task_history` with the actor from the
  `syllo.actor` GUC (`set_config('syllo.actor', 'import', true)`).
* `profiles.is_demo` can only be set by privileged roles.
* `is_privileged()` = current role is not `anon`/`authenticated` **and** the JWT role
  claim is not `anon`/`authenticated` (correct inside SECURITY DEFINER functions).
* **School passwords are never stored.** `school_connections` / `calendar_connections`
  only hold opaque references (`access_token_ref`, `refresh_token_ref`,
  `credentials_ref`) to secrets held server-side (e.g. Supabase Vault).
* AI confirmation tokens: store a SHA-256 digest in `ai_action_logs.confirmation_token`;
  expired tokens are cleared by the purge job.

### Storage

Private buckets `imports` (20 MiB), `documents` (50 MiB), `attachments` (25 MiB),
`avatars` (2 MiB). Objects must be stored at `<auth.uid()>/…`; `storage.objects`
policies enforce the prefix for select/insert/update/delete, and table CHECKs enforce
the same prefix for paths stored in rows. Serve files with short-lived signed URLs.
The block is skipped when the `storage` schema does not exist (plain Postgres).

### Realtime

`tasks`, `calendar_events`, `study_sessions`, `subjects`, `task_subtasks` are added to
the `supabase_realtime` publication (skipped when it does not exist). RLS applies to
change feeds.

## Functions

| Function | Who | Purpose |
| --- | --- | --- |
| `handle_new_user()` | trigger on `auth.users` | creates profile, preferences and 12 notification preference rows; reads `preferred_name`/`full_name`/`name`, `locale`, `timezone`, `birth_year` from `raw_user_meta_data` defensively |
| `export_my_data()` | authenticated (SECURITY INVOKER) | JSON export of all of the caller's rows, secrets/vectors stripped |
| `delete_my_account()` | authenticated (SECURITY DEFINER) | deletes the caller's `auth.users` row → cascades everywhere; audits without identity |
| `purge_expired_data(soft, imports, logs)` | service role | retention job (below); returns `storage_objects` to remove |
| `increment_ai_usage(user, kind, date, …)` | service role | atomic quota counter upsert |
| `register_device_token(token, platform, …)` | authenticated | moves a push token to the caller (device switched accounts) |
| `has_entitlement(key)` | authenticated | does the caller hold an active entitlement |
| `consume_rate_limit(key, limit, window_seconds)` | service role | atomic fixed-window counter for the shared API rate limiter; `key` must be a 64-char hex digest |
| `purge_rate_limit_buckets(grace)` | service role | drops ended windows (also called by `purge_expired_data()`) |

## Retention & deletion

* **Account deletion** (preferred flow, `POST /api/v1/account/delete` in `apps/web`):
  1. list and remove the user's Storage objects under `<uid>/` in all four buckets,
  2. cancel the Stripe subscription (RevenueCat is store-managed),
  3. `auth.admin.deleteUser(uid)` — every user-owned row cascades.
  `delete_my_account()` performs step 3 from SQL and is the fallback.
  `profiles.deleted_requested_at` records a pending request.
* **`purge_expired_data()`** — run daily by the cron endpoint (`/api/v1/cron/*`) with the
  service role:
  * hard-deletes rows soft-deleted more than 30 days ago (children cascade),
  * marks Smart Import uploads as deleted (`original_deleted_at`) when the batch is
    confirmed/cancelled/failed or older than 7 days, unless `retain_upload`,
  * deletes sent/failed/cancelled notifications and sync logs older than 90 days,
    scrubs billing webhook payloads older than 90 days (ids kept for idempotency),
    clears expired AI confirmation tokens, drops ended rate-limit windows,
  * returns `{ counts, storage_objects: [{ bucket, path }] }` — the caller must delete
    those objects with the Storage API (SQL cannot delete files).

## Running migrations

```bash
supabase link --project-ref <ref>
supabase db push                 # applies supabase/migrations in order (never seeds)
-- once, on production (hosted Supabase does not allow ALTER DATABASE … SET):
insert into app_private.instance_settings (key, value) values ('environment', 'production');
```

Local stack (needs Docker): `supabase start` then `supabase db reset` (migrations + seed).

## Tests (no Docker needed)

```bash
pnpm db:test                    # = bash supabase/tests/run.sh
bash supabase/tests/run.sh --keep   # leave the cluster running for psql debugging
```

The runner initialises a throwaway PostgreSQL cluster in `supabase/tests/.pgdata`
(gitignored) on a free port — as the `postgres` OS user when run as root — applies
`tests/shim.sql` (roles `anon`/`authenticated`/`service_role`, `auth.users`,
`auth.identities`, `auth.uid()/role()/jwt()` reading `request.jwt.claims` like
Supabase), all migrations, the seed **twice** (idempotency), verifies the seed refuses
to run with `app.environment=production`, then runs `tests/sql/*.sql`:

| File | Covers |
| --- | --- |
| `01_schema.sql` | all 50 tables exist, RLS on every table, no anon grants, policies use `(select auth.uid())`, server-only tables not writable, soft-delete columns, enum drift |
| `02_new_user.sql` | `handle_new_user` rows + metadata parsing/fallbacks, `is_demo` protection, cascade on user delete |
| `03_isolation.sql` | user A cannot select/update/delete any other user's rows in any table (40+ tables with fixtures), cannot insert as B, cannot reference B's subjects/tasks/decks |
| `04_server_only.sql` | clients cannot write subscriptions, entitlements, AI usage/logs/messages, audit/sync logs, billing events, history; service role can; webhook idempotency; `increment_ai_usage` |
| `05_tasks.sql` | `original_instructions` immutability, status bookkeeping, history diffs + actor, version bumps, child owner mismatch, unique external ids / idempotency keys |
| `06_dates.sql` | `due_date` unchanged under six session timezones (incl. DST day), instants stable, timezone validation |
| `07_privacy.sql` | `export_my_data` returns only own data without secrets, `purge_expired_data`, `delete_my_account` cascade |
| `08_seed.sql` | demo data shape (10 subjects, 08:30 40-minute timetable, boxing Tue/Thu 18:00, 1–10 grades, FTS) |
| `09_billing.sql` | billing tables and entitlements |
| `10_security.sql` | shared rate limiter (counting, windows, digest-only keys, no client access, purge); every table has RLS + a policy or is declared server-only; SECURITY DEFINER functions pin `search_path` and are not callable by `anon` / only allow-listed ones by `authenticated` |

Override the PostgreSQL binaries with `PG_BIN=/usr/lib/postgresql/17/bin` and the port
with `PG_PORT`.

## Regenerating TypeScript types

`packages/database/src/types.ts` uses the exact `supabase gen types typescript` format.

```bash
pnpm --filter @syllo/database gen:types           # throwaway cluster + scripts/gen-types.mjs (no Docker)
pnpm --filter @syllo/database gen:types:supabase  # official generator against `supabase start`
```

`scripts/gen-types.mjs` introspects `pg_catalog` via `psql`; it always types
`document_chunks.embedding` (pgvector, present on Supabase) even when the local cluster
lacks the extension.

## Seed (development only)

`supabase/seed/seed.sql` (configured in `supabase/config.toml` → `[db.seed]`) creates the
fictional student **Kristofers** — `demo@syllo.dev` / `syllo-demo-2026`, Europe/Riga,
10th grade at the fictional "Zerrlo Demo vidusskola" — with 10 subjects (Matemātika …
Datorika), a Monday–Friday timetable (08:30 start, 40-minute lessons, 10-minute breaks,
lunch after lesson 4), homework, PD/ieskaite/formative tests and mājas lasīšana dated
relative to `CURRENT_DATE` (one overdue, one completed), boxing Tue/Thu 18:00, guitar,
family dinner (protected), availability and sleep windows, a study plan with sessions,
1–10 grades, flashcards, a searchable formula sheet and a backpack list.

Safeguards:
* aborts when the database is marked production: `app_private.instance_settings` has
  `environment = production` (works on hosted Supabase) or `app.environment = 'production'` is set,
* only touches the fixed demo user id `de300000-0000-4000-8000-00000000de30`
  (re-running deletes and recreates that account; idempotent),
* the profile is flagged `is_demo = true`; demo data is never mixed with real accounts,
* `supabase db push` never runs seeds.
