# Syllo server API (`/api/v1`)

Served by `apps/web` route handlers built with `createHandler` from `@syllo/api`; business logic
lives in `@syllo/api/server` (`packages/api/src/{ai,planning,imports,integrations,notifications}`)
so it is unit-testable without Next. Simple CRUD (subjects, tasks, events, preferences) goes
straight to Supabase via `@syllo/database` under Row Level Security — the API only exists where
work must happen on the server (AI, secrets, service-role tables, multi-step writes, cron).

## Conventions

- **Auth**: web uses the Supabase cookie session; mobile sends `Authorization: Bearer <access token>`.
  Cron routes need `Authorization: Bearer $CRON_SECRET`.
- **Envelope**: success `{"data": …}`; failure `{"error": {"code", "message", "requestId", "details?"}}`.
  Codes: `unauthorized`, `forbidden`, `validation_failed`, `not_found`, `rate_limited`, `unavailable`,
  `requires_configuration`, `subscription_required`, `conflict`, `internal`. `details.messageKey`
  (when present) is an i18n key for the UI.
- **Honest unavailability**: a missing key (OpenAI, Google, service role, encryption key) returns
  `requires_configuration` — never a fabricated success.
- Every query is filtered by the caller's `user_id` in addition to RLS; service-role access is
  only used for server-written tables and always scoped to the verified user.
- Request ids (`x-request-id`), per-route rate limits and redacted structured logs are built in.
  Limits are shared across instances (Postgres `consume_rate_limit`, keys HMAC-hashed); unsafe
  user routes without their own rule get 120/min per user. Error logs are forwarded to Sentry
  (when configured) through the same redaction plus `apps/web/lib/monitoring/scrub.ts`.
- **CSRF:** cookie-authenticated POST/PUT/PATCH/DELETE must send an `Origin` equal to the app's
  origin (or `Sec-Fetch-Site: same-origin`); otherwise `403 forbidden` with `details.reason =
  "cross_site"`. Bearer-token (mobile) requests are not affected.
- Multipart uploads are read with a byte cap before parsing (`lib/api/body.ts`); binary files must
  match their declared type by magic bytes.

## AI assistant

| Method | Path | Body / query | Result |
|---|---|---|---|
| POST | `/ai/chat` | `{conversationId?, message, attachments?: [{storagePath, mimeType}], images?: [{mimeType, data}], keepImages?}` | **SSE** stream (below) |
| POST | `/ai/actions/{id}/confirm` | `{token}` | `ToolExecutionResult` (`executed`, with `undo` when available) |
| POST | `/ai/actions/{id}/decline` | `{token}` | `{declined}` |
| POST | `/ai/actions/{id}/undo` | — | `{ok, message}`; `conflict` when not undoable / window passed |
| GET | `/ai/conversations` | `?search=` | `{conversations: [{id,title,last_message_at,created_at}]}` |
| GET | `/ai/conversations/{id}` | — | `{conversation, messages}` |
| PATCH | `/ai/conversations/{id}` | `{title}` | `{conversation}` |
| DELETE | `/ai/conversations/{id}` | — | `{deleted}` (soft delete) |

Attachments come in two forms, which can be combined (at most 5 in total):

- **Stored files (web)**: `attachments[].storagePath` = `<bucket>/<uid>/…` in a private bucket
  (`attachments`, `imports` or `documents`); ownership is checked. Images are passed to the model
  through a 5-minute signed URL; text files are read; documents use their extracted chunks.
- **Inline images (mobile)**: `images[] = {mimeType, data}` with base64 `data` (a `data:` prefix is
  accepted). The limits match Smart Import screenshot uploads: PNG/JPEG/WebP/HEIC, at most 10 MB
  each, at most 4 images, and the declared type must match the file's magic bytes. Inline images go
  to the model for this turn only and are **not stored**, unless `keepImages: true`, in which case
  they are saved privately under `attachments/<uid>/assistant/`. They are never written to
  `ai_messages` either way. The request body limit for this route is 60 MB.

`/ai/chat` streams `text/event-stream`; every event is `data: <json>\n\n` with `type`:

- `conversation` `{conversationId, title, created}` — always first.
- `text` `{delta}` — assistant text (markdown; `$…$` / `$$…$$` math).
- `tool_call` `{callId, toolName}` / `tool_result` `{callId, toolName, status, summary, actionId, undoAvailable}`.
- `confirmation_required` `{callId, actionId, toolName, preview: {summary, changes, impact}, reasons, confirmationToken, expiresAt}`.
  The token is sent to the client only; the model sees "awaiting confirmation". Only its SHA-256
  is stored (`ai_action_logs.confirmation_token`); confirming claims it atomically
  (`update … where status='previewed' and confirmation_token=hash and confirmation_expires_at>now()`),
  so a token works once, for its owner, before it expires.
- `done` `{messageId, text, stopReason, usage}` / `error` `{code, messageKey, retryable}`.

Usage limits (`checkUsage` + `increment_ai_usage`) are enforced before the model is called;
over the limit → `subscription_required` (free) or `rate_limited` (pro). Turns started from imported
content run as `untrusted_content`: mutating tools are rejected, whatever the content says.

## Tasks

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/tasks/parse` | `{text, locale?}` | `{draft, hints, usedAi}` — never saves. Lexicon fallback without AI or when the provider fails. |
| POST | `/tasks/{id}/ai` | `{action: explain\|breakDown\|estimate, question?, socratic?}` | explanation / suggested steps (saved only when the student adds them) / personalised estimate (no AI needed) |

## Smart Import

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/imports` | multipart `files[]`, `kind` (`screenshot`\|`photo`\|`pdf`\|`timetable`\|`text`), `retainUpload`; or JSON `{kind:'text', text}` | `{batch, candidates, reused}` |
| GET | `/imports` | `?limit=` | `{imports}` (history) |
| GET | `/imports/{id}` | — | `{batch, candidates}` |
| POST | `/imports/{id}/confirm` | `{candidates: [{id, selected, edits?, mergeIntoTaskId?}]}` | `{created, merged, skipped}` (task ids) |
| DELETE | `/imports/{id}` | — | `{cancelled}` |
| POST | `/imports/ics` | multipart `file` (.ics) | `{connectionId, calendarName, imported, warnings, stats}` |

Web and mobile both send multipart `files[]` (a `files` field is also accepted), `kind` and
`retainUpload` (`"true"`/`"false"`). Uploads are validated (type sniffing, size, count) and stored in the private `imports` bucket under
`<uid>/<batch>/`. Identical content (SHA-256 `content_hash`) reuses the earlier batch. Candidates
get duplicate detection against existing tasks (`findDuplicate`). Confirming is idempotent
(`tasks.idempotency_key = candidate id`), merges never overwrite the task's `locked_fields`, and
originals are deleted afterwards unless `retain_upload`. Without AI, pasted text uses the
deterministic extractor. PDFs are read from their text layer on the server (`unpdf`), so they work with or without AI; scanned PDFs without text return `unavailable`. Images without AI return `requires_configuration`. ICS events are upserted on
`(connection_id, external_calendar_id, external_event_id)`, so re-imports update in place.

## Planning

| Method | Path | Body / query | Result |
|---|---|---|---|
| GET | `/planning/today` | — | `{date, summary, recommendation, prediction, topPriorities, nextLesson}` |
| POST | `/planning/recalculate` | — | `{updated, total}` (stores `priority_level/score/explanation`) |
| POST | `/planning/proposals` | `{trigger: manual\|missed_session\|overran\|new_task\|completed_early, horizonDays?}` | `{proposalId, proposal}` (draft `study_plan_versions` row) |
| GET | `/planning/proposals/{id}` | — | `{proposalId, proposal, acceptedAt, undoneAt}` |
| POST | `/planning/proposals/{id}/apply` | `{selection?: changeId[]}` | `{applied: {moved, created, removed, skipped}}` |
| POST | `/planning/proposals/{id}/undo` | — | `{restored}` |
| GET | `/planning/workload` | `?from&to` (local dates) | `{days: [{date, requiredMinutes, availableMinutes, level}]}` |
| GET | `/planning/free-time` | `?minutes=30` | `{recommendations}` |
| POST | `/planning/recovery` | — | `{proposalId, proposal}` (catch-up plan, nothing applied) |
| GET | `/planning/backpack` | `?date=` | `{date, items}` |

Applying never touches fixed items: school lessons, external calendar events, and study sessions
that are locked, manual (`is_flexible=false`), not `planned`, or already started. Undo only reverts
sessions still where the proposal put them.

## Devices & notifications

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/devices` | `{token, platform, locale?, timezone?, deviceName?, appVersion?}` | `{device}` via `register_device_token` |
| GET | `/notifications` | `?limit&unread=true` | `{notifications, unread}` |
| POST | `/notifications/{id}/read` | — (`id`=`all` marks all) | `{read}` |
| POST | `/cron/notifications` | cron | plans per user (`planNotifications`), upserts by `dedupe_key`, cancels obsolete, sends due via Expo, revokes invalid tokens |
| POST | `/cron/purge` | cron | `purge_expired_data()` then deletes the returned storage objects |

## Integrations

| Method | Path | Result |
|---|---|---|
| GET | `/integrations?platform=web` | `{catalog, connections}` — availability: `available`, `requires_configuration`, `requires_partnership`, `planned`… |
| GET | `/integrations/google/authorize?returnTo=&format=redirect\|json` | 303 to Google (PKCE + signed state cookie) or `requires_configuration` |
| GET | `/integrations/google/callback` | stores tokens encrypted (`EncryptedTokenVault`, AES-GCM, `INTEGRATION_TOKEN_ENCRYPTION_KEY`) in `calendar_connections.credentials_ref`, first sync, 303 back with `?google=connected\|denied\|error` |

## Billing (see `docs/architecture/billing.md`)

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/billing/status` | — | `{plan, status, periodEnd, cancelAtPeriodEnd, inGracePeriod, graceEndsAt, provider, billingInterval, overlapping, entitlements[], usage: {chat, imports, generations: {used, limit, remaining, period}}}` |
| POST | `/billing/checkout` | `{period: monthly\|yearly}` | `{url}` (Stripe Checkout); `conflict` when already Pro; `requires_configuration` without Stripe env |
| POST | `/billing/portal` | — | `{url}` (Stripe Billing Portal); `not_found` without a web customer |
| POST | `/webhooks/stripe` | raw Stripe event + `Stripe-Signature` | `{received, status\|duplicate}`; 401 on a bad signature, 503 on processing errors (Stripe retries) |
| POST | `/webhooks/revenuecat` | `{event}` + `Authorization: <REVENUECAT_WEBHOOK_AUTH>` | same as above |

Pro-only endpoints answer `subscription_required` (HTTP 402) with `details.entitlement` (e.g.
`practice_tests`, `documents.analysis`, `analytics.advanced`, `scheduling.advanced`,
`workload.advanced`, `exam_prep.personalised`). AI limits on Free also answer
`subscription_required`, with `details.messageKey` and no `entitlement`. `POST /planning/recalculate`
also returns `nextChangeAt`, the next time a priority level changes only because time passes.

## Account (stage 1)

`GET /me`, `DELETE /account`, `GET /account/export`, `POST /account/sign-out-all`, `GET /health`.
