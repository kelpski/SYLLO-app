# Zerrlo server API (`/api/v1`)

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
- Multipart and inline uploads are limited to 4 MB (+ 64 KiB); larger files use `POST /uploads`
  (below). Bodies are read with a byte cap before parsing; files must match their type by magic bytes.
- Webhook ledger: a repeated event id is acknowledged without processing; a second delivery while
  the first is still being processed (< 2 min) gets `503` so the provider retries later.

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

- **Stored files**: `attachments[].storagePath` = `<bucket>/<uid>/…` in a private bucket
  (`attachments`, `imports` or `documents`); ownership is checked. Use this for any image over the
  inline limit: upload it with `POST /uploads` (`purpose: "chat_image"`) and send
  `{storagePath, mimeType}`. For paths made by `/uploads` the type comes from the path, not from
  `mimeType`. Images are downloaded and re-checked (≤ 10 MB, magic bytes) and then passed to the
  model through a 5-minute signed URL; text files are read; documents use their extracted chunks.
- **Inline images (mobile)**: `images[] = {mimeType, data}` with base64 `data` (a `data:` prefix is
  accepted). The limits match Smart Import screenshot uploads: PNG/JPEG/WebP/HEIC, at most 10 MB
  each, at most 4 images, and the declared type must match the file's magic bytes. Inline images go
  to the model for this turn only and are **not stored**, unless `keepImages: true`, in which case
  they are saved privately under `attachments/<uid>/assistant/`. They are never written to
  `ai_messages` either way. **The whole request body is limited to 4 MB + 64 KiB** (base64 adds
  a third, so about 3 MB of images); above that the route answers `422 validation_failed` with
  `details: {reason: "use_direct_upload", maxBytes, messageKey: "import.errors.useDirectUpload"}`.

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

## Uploads (direct to storage)

Serverless hosts cap request bodies (Vercel ≈ 4.5 MB), so files larger than the inline limits go
straight from the client to a private Supabase Storage bucket. Three steps:

**1. Ask for an upload ticket** — `POST /api/v1/uploads` (user auth; 30/min)

```jsonc
// request
{ "purpose": "import" | "chat_image" | "document" | "attachment",
  "fileName": "page-1.jpg",          // 1–255 chars, informational only
  "mimeType": "image/jpeg",          // must be allowed for the purpose (table below)
  "size": 5242880 }                  // bytes, > 0 and ≤ the purpose limit
// 200 response
{ "data": {
    "bucket": "imports",
    "path": "<uid>/import/<uuid>.jpg",
    "storagePath": "imports/<uid>/import/<uuid>.jpg",   // send this to the API in step 3
    "token": "<signed upload token>",
    "signedUrl": "https://<project>.supabase.co/storage/v1/object/upload/sign/imports/<uid>/import/<uuid>.jpg?token=…",
    "contentType": "image/jpeg",
    "maxBytes": 20971520,
    "expiresAt": "2026-12-24T12:00:00.000Z" } }          // 2 h (fixed by Supabase)
```

Errors: `422 validation_failed` with `details.reason` = `unsupported_type` (plus `allowed`),
`file_too_large` (plus `maxBytes`), `empty_file`; `requires_configuration` without the service role.

| purpose | bucket | max size | types |
|---|---|---|---|
| `import` | `imports` | 20 MB | PNG, JPEG, WebP, HEIC/HEIF, PDF |
| `chat_image` | `attachments` | 10 MB | PNG, JPEG, WebP, HEIC/HEIF |
| `document` | `documents` | 50 MB | PDF, PNG, JPEG, WebP, TXT, Markdown, DOCX, PPTX |
| `attachment` | `attachments` | 25 MB | images incl. GIF, PDF, TXT, Markdown, DOCX, PPTX, XLSX |

The path is chosen by the server (`<uid>/<purpose>/<uuid>.<ext>`, extension from `mimeType`);
the client cannot pick it.

**2. Upload the bytes to Storage** with the token: `supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType })`,
or `PUT <signedUrl>` with the file as the body and `Content-Type: <contentType>` (also
`x-upsert: false`). Storage applies the bucket's size limit and MIME allowlist. No Zerrlo auth
header is needed for this step; the token only works for that one path.

**3. Use `storagePath`** in the API call:
- Smart Import: `POST /imports` `{kind, storagePaths: [storagePath…], fileNames?, retainUpload?}`;
- assistant: `POST /ai/chat` `attachments: [{storagePath, mimeType}]`;
- documents: the web inserts a `documents` row with `storage_bucket = 'documents'` and
  `storage_path = path`, then calls `POST /documents/{id}/process`.

The server re-checks every reference before use: it must match
`<bucket>/<own uid>/<purpose>/<uuid>.<ext>` for an allowed purpose (else `403 forbidden`,
`details.reason` = `invalid_storage_path` | `not_owner` | `wrong_purpose`), the object must exist
(`404`, `upload_missing`), and its size and magic bytes must match the type (`422`,
`file_too_large` | `type_mismatch` | `empty_file`). Imports copy the files into the batch folder
and delete the staged originals. Unclaimed `import` and `chat_image` uploads are deleted by the
daily purge after 24 hours (`list_stale_staged_uploads`, migration 0017).

## Tasks

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/tasks/parse` | `{text, locale?}` | `{draft, hints, usedAi}` — never saves. Lexicon fallback without AI or when the provider fails. |
| POST | `/tasks/{id}/ai` | `{action: explain\|breakDown\|estimate, question?, socratic?}` | explanation / suggested steps (saved only when the student adds them) / personalised estimate (no AI needed) |

## Smart Import

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/imports` | JSON `{kind: 'screenshot'\|'photo'\|'pdf'\|'timetable', storagePaths: string[] (1–10, from `/uploads` with `purpose: "import"`), fileNames?: string[], retainUpload?}`; or multipart `files[]`, `kind`, `retainUpload` (≤ 4 MB + 64 KiB in total, else `422` with `details.reason = "use_direct_upload"`); or JSON `{kind:'text', text}` | `{batch, candidates, reused}` |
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
| GET | `/billing/status` | — | `{plan, status, periodEnd, cancelAtPeriodEnd, inGracePeriod, graceEndsAt, provider, billingInterval, overlapping, entitlements[], widgets, studyGenerations, usage: {chat, imports, generations: {used, limit, remaining, period}}}` |
| POST | `/billing/checkout` | `{period: monthly\|yearly}` | `{url}` (Stripe Checkout); `conflict` when already Pro; `requires_configuration` without Stripe env |
| POST | `/billing/portal` | — | `{url}` (Stripe Billing Portal); `not_found` without a web customer |
| POST | `/webhooks/stripe` | raw Stripe event + `Stripe-Signature` | `{received, status\|duplicate}`; 401 on a bad signature, 503 on processing errors (Stripe retries) |
| POST | `/webhooks/revenuecat` | `{event}` + `Authorization: <REVENUECAT_WEBHOOK_AUTH>` | same as above; events whose `event_timestamp_ms` is older than `REVENUECAT_EVENT_MAX_AGE_HOURS` (default 72) or > 5 min in the future → `200 {received, status: "ignored", reason: "outside_window"}` (replay protection) |

Pro-only endpoints answer `subscription_required` (HTTP 402) with `details.entitlement` (e.g.
`practice_tests`, `documents.analysis`, `analytics.advanced`, `scheduling.advanced`,
`workload.advanced`, `exam_prep.personalised`). AI limits on Free also answer
`subscription_required`, with `details.messageKey` and no `entitlement`. `POST /planning/recalculate`
also returns `nextChangeAt`, the next time a priority level changes only because time passes.

## Account

`GET /me`, `DELETE /account`, `GET /account/export`, `POST /account/sign-out-all`, `GET /health`.

### `DELETE /api/v1/account`

Request: `{ "confirmation": "DELETE", "password"?: string }` (password needed unless the student
signed in within the last 10 minutes). Order on the server: re-authentication → cancel Stripe
subscriptions and delete the Stripe customer and `billing_customers` rows → delete the RevenueCat
subscriber (`REVENUECAT_SECRET_API_KEY`; skipped with a `requires_configuration` log entry when
unset) → revoke Google Calendar grants → delete storage under `<uid>/` → delete the auth user.
A Stripe failure aborts with `503 unavailable` (`details.messageKey = "billing.cancelBeforeDelete"`)
and nothing is deleted.

Success response (exact shape):

```jsonc
{ "data": {
    "deleted": true,
    "storageObjectsRemoved": 12,
    "storeSubscription": {
      "active": true,                       // an App Store / Google Play subscription is active AND set to renew
      "stores": ["app_store"],              // each of "app_store" | "play_store" | "other"; [] when active is false
      "renewsAt": "2027-01-20T00:00:00Z"    // latest period end of those subscriptions, or null
    },
    "revenueCat": "deleted"                 // "deleted" | "not_found" | "requires_configuration" | "failed"
} }
```

Deleting the account cannot cancel a store subscription. When `storeSubscription.active` is true
the client must tell the student to cancel it in the App Store / Google Play (it keeps billing
otherwise). Subscriptions already cancelled (`cancel_at_period_end`) do not count.
