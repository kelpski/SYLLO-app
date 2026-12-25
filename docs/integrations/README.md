# Werloo integrations, AI and notifications

This page covers three packages: `@syllo/integrations`, `@syllo/ai` (server-only) and `@syllo/notifications`.

## 1. Provider architecture

```
packages/integrations/src
  types.ts        SchoolProvider + CalendarProvider contracts, ImportedCalendarEvent
  registry.ts     getIntegrationCatalog(env, { platform }) → honest availability for every integration
  ics.ts          RFC 5545 parser / importer (RRULE, EXDATE, RECURRENCE-ID) / exporter
  google.ts       Google Calendar v3 (REST + fetch)
  microsoft.ts    Outlook / Microsoft 365 via Microsoft Graph v1.0
  eklase.ts       E-klase (flag-gated, official access only) + planned school providers
  manual.ts       Always-available import paths + upload validation (magic-number sniffing)
  crypto.ts       AES-256-GCM token encryption + TokenVault
  oauth.ts        PKCE (S256), state, token requests
```

Each provider exposes `availability()`, which returns `{ availability, reason }`:

| availability             | Meaning                                                    | UI                                   |
| ------------------------ | ---------------------------------------------------------- | ------------------------------------ |
| `available`              | Works in this deployment                                   | Connect button                       |
| `requires_configuration` | Code exists, but the server is missing credentials         | "Not configured yet", no button      |
| `planned`                | On the roadmap                                             | "Coming later" badge                 |
| `unavailable`            | Switched off by policy or no official access               | Explanation + import alternatives    |

`reason` is an i18n key (`MessageRef`). When a provider is not available, **every data method throws
`IntegrationUnavailableError`**. Nothing returns made-up data. The marketing site's integrations
section reads the same catalogue.

Default catalogue with no env configured:

| Integration                                                                    | Availability                                    |
| ------------------------------------------------------------------------------ | ----------------------------------------------- |
| Manual input, Screenshot / Text / PDF import, Calendar file (.ics) import      | available                                       |
| Google Calendar, Outlook                                                       | requires_configuration                          |
| Device calendar                                                                | available on iOS/Android; `unavailable` on web  |
| E-klase                                                                        | unavailable (see §2)                            |
| Mykoob, Google Classroom, Microsoft Teams for Education, Moodle                 | planned                                         |

## 2. E-klase policy: official access only

- No scraping, no unofficial or private endpoints, no reverse-engineered apps.
- Werloo **never** asks for or stores E-klase usernames or passwords.
- `EKLASE_INTEGRATION_ENABLED=false` (the default) makes the provider `unavailable` with the key
  `integrations.eklase.unavailable`. The UI text for that key: "Automatic E-klase synchronisation is
  currently unavailable. You can import your school information using screenshots or copied text."
- With the flag on, the provider is `requires_configuration` until **all** of these are set, using
  values provided officially by E-klase: `EKLASE_CLIENT_ID`, `EKLASE_CLIENT_SECRET`,
  `EKLASE_AUTHORIZE_URL`, `EKLASE_TOKEN_URL` and `EKLASE_API_BASE_URL`. `EKLASE_SCOPES` is optional.
  No endpoint is hard-coded.
- When fully configured, the OAuth client works (`authorizeUrl`, `handleCallback`, `refresh`).
  The data methods stay `unavailable` (`integrations.eklase.apiSpecPending`) until the official
  API contract is implemented: see `TODO(eklase-official-api)` in `eklase.ts` and the
  `EKLASE_DATA_API_IMPLEMENTED` constant.
- `detectScheduleChanges()` is a pure, shared function (`schoolChanges.ts`). It works for any
  provider, and also for the timetable snapshots that Smart Import produces.

## 3. Google Calendar setup

1. In Google Cloud Console, create an OAuth client of type "Web application" and enable the
   Google Calendar API.
2. Add these authorised redirect URIs:
   - `https://<APP_WEB_URL>/api/v1/integrations/google/callback`
   - `http://localhost:3000/api/v1/integrations/google/callback` (development)
   - Mobile uses the same web callback (system browser → universal/app link back to the app).
3. Set `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET`. Optionally set
   `GOOGLE_CALENDAR_WRITE_ENABLED=true` to request the `calendar.events` scope, which is needed to
   export Werloo sessions. Without it, only `calendar.readonly` is requested.
4. Scopes are sensitive, so Google's OAuth verification is required before public launch.

Flow: `createPkcePair()` + `createOAuthState()`. Store the verifier and state server-side (short
TTL), then call `authorizeUrl({ redirectUri, state, codeChallenge })`. The URL requests
`access_type=offline` and `prompt=consent`. On the callback, compare the state and call
`exchangeCode({ code, redirectUri, codeVerifier })`. Save the result with `TokenVault.save()`.

Sync: `listEvents(tokens, calendarId, range)` uses `singleEvents=true`, `timeMin`/`timeMax` and
pagination, and returns `nextSyncToken`. Later runs pass `{ syncToken }`. A `410` response raises
`IntegrationError` with code `sync_token_invalid`: do a full re-sync. Cancelled events come back in
`deletedExternalIds`. `refresh()` keeps the existing refresh token, because Google does not
return a new one.

## 4. Outlook / Microsoft 365 setup

1. In Entra ID, go to App registrations → New registration. Choose multitenant + personal
   accounts (`MICROSOFT_TENANT_ID=common`, the default).
2. Add these Web redirect URIs: `https://<APP_WEB_URL>/api/v1/integrations/microsoft/callback`
   (plus the localhost variant).
3. Create a client secret and set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`.
4. Add the delegated permissions `offline_access`, `User.Read` and `Calendars.Read`. With
   `MICROSOFT_CALENDAR_WRITE_ENABLED=true`, use `Calendars.ReadWrite` instead.

Sync uses `calendarView/delta` with the `Prefer: outlook.timezone="UTC"` header. The returned
`@odata.deltaLink` is the sync token. Only links on `graph.microsoft.com` are accepted. Created
events set `transactionId = sylloEventId`, so a retried request is idempotent.
`disconnect()` cannot revoke delegated tokens on Microsoft's side: the server deletes the stored
tokens, and users can remove the app at myapps.microsoft.com.

**External calendar writes** (`createEvent`, `updateEvent`, `deleteEvent`) must only run after
explicit user confirmation. The AI executor enforces this through the `external_calendar_write`
rule.

## 5. ICS import and export

`importIcs(text, { range, defaultTimezone, maxInstances })`:

- Handles line unfolding, text unescaping and quoted parameters.
- Supports `DTSTART`/`DTEND`/`DURATION` with `TZID`, UTC, floating and all-day (`VALUE=DATE`) values.
- TZID resolution: IANA names, Outlook/Windows names (e.g. `FLE Standard Time` → `Europe/Riga`),
  and prefixed names (`/mozilla.org/…/Europe/Riga`). Unknown zones fall back to `X-WR-TIMEZONE`
  or the student's zone, and add a warning.
- RRULE support: `DAILY`/`WEEKLY`/`MONTHLY`/`YEARLY` with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`
  (including ordinals such as `-1FR`), `BYMONTHDAY`, `BYMONTH` and `BYSETPOS`, plus `EXDATE`,
  `RDATE` and `RECURRENCE-ID` overrides (moved or cancelled). Occurrences are expanded in local
  wall time, so they stay at the same local time across DST changes. Expansion is capped
  (default 2000 instances) and clipped to the requested range.
- DST gap times (e.g. 03:30 on the spring-forward day) move forward by the gap. Ambiguous autumn
  times use the earlier instant.
- Stable `externalId` = `UID`, or `UID::<recurrence id>` for an instance. Re-imports update
  events instead of duplicating them.
- `eventType` is guessed with a keyword heuristic in Latvian and English, for example
  treniņš/training → `sports_training`, ārsts → `personal_appointment`, brīvlaiks → `break`.
- Warnings are i18n keys: `integrations.ics.warnings.{notCalendar,missingStart,unknownTimezone,unsupportedRecurrence,tooManyInstances}`.

`exportIcs(events, { calendarName, timezone })` produces CRLF lines folded to 75 octets
(UTF-8 safe), escaped text, UTC timed events and `VALUE=DATE` all-day events.

## 6. Token security

- OAuth tokens are encrypted **on the server** before they are stored: AES-256-GCM through
  WebCrypto `crypto.subtle`, which runs on Node 22 and edge runtimes. Each value uses a random
  96-bit IV.
- The additional authenticated data binds each ciphertext to `user + provider + account`, so a
  ciphertext copied to another row will not decrypt.
- Key: `INTEGRATION_TOKEN_ENCRYPTION_KEY` (32 bytes, base64). Generate one with
  `generateEncryptionKeyBase64()` or `openssl rand -base64 32`.
- Key rotation: move the old key to `INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS` (with
  `…_PREVIOUS_ID`, default `k0`) and set a new current key (`…_KEY_ID`, default `k1`).
  `EncryptedTokenVault.load()` re-encrypts values with the new key as it reads them.
- Tokens are never sent to clients. Only `getStatus()` results are.
- Disconnecting revokes the token at Google and deletes the stored ciphertext.

## 7. AI safety (summary of `@syllo/ai`)

- Server-only. `createAiProvider(loadAiConfig(process.env))` returns `null` when
  `OPENAI_API_KEY` is missing. The UI then shows `ai.errors.notConfigured`, and the deterministic
  fallbacks still work: lexicon task parsing and basic text import.
- Imported content is always wrapped with `wrapUntrusted()` (nonce-fenced, spoofed delimiters
  neutralised) and stripped of personal data with `redactPii()` (emails, phones, Latvian personal
  codes, IBANs, cards).
- The `ToolExecutor` validates every call with zod. It rejects mutating tools when the turn was
  triggered by untrusted content or a system job. Mutations that are deletions, bulk changes,
  deadline changes on more than one task, external calendar writes, touch protected commitments,
  or follow untrusted data in context return a preview plus a one-time confirmation token. Tokens
  are 256-bit, stored only as a SHA-256 hash, bound to user + tool + arguments, expire after
  10 minutes and can be used once. The model never sees the token.
- Every mutation is written to an action log (`ai_action_logs`) with an undo payload (24 h undo window).

## 8. Notifications

`planNotifications()` in `@syllo/notifications` is a pure planner. The server runs it from cron
(`/api/v1/cron/notifications`) and whenever tasks, sessions or preferences change. It returns
`toSchedule` and `toCancel`:

- **Deterministic dedupe keys** that include the relevant date/time, e.g.
  `homework_deadline:<taskId>:<dueDate>[T<time>]:<leadMinutes>`, `morning_briefing:<date>`,
  `weekly_report:<ISO week>`. Changing a deadline or completing a task makes the old key
  obsolete, so it is cancelled. Delivered keys are never re-sent.
- **Quiet hours** (default 22:00–07:00): shiftable categories move to the end of quiet hours. They
  are dropped instead if that time is past the deadline, lesson or session start.
  `upcoming_lesson`, `evening_summary` and `weekly_report` are not shiftable.
- **Caps**: per-category daily caps (imports 3, recommendations 1), then a global daily cap
  (default 8). Notifications already sent count toward the cap. Higher priority and earlier
  notifications win.
- **Time zones / DST**: all local maths uses the student's IANA zone (`zonedInstant`).
- With the default due time of 08:00, homework reminders land at 19:00 the evening before and
  07:00 on the day. Assessment reminders land at 19:00 three days and one day before.

**Cross-device coordination.** Notifications are planned per user, not per device.
`scheduled_notifications` must have a unique `(user_id, dedupe_key)` index, so concurrent planner
runs cannot create duplicates. The sender fans each logical notification out to all of the user's
Expo tokens. Every push carries `data.dedupeKey`, so each device's notification centre and the
in-app inbox can collapse duplicates. Locally scheduled offline reminders on mobile use the same
key as their identifier and are replaced when the server copy arrives. Acting on a notification
on one device (complete or snooze) updates the task. The next planner run then cancels the
remaining reminders everywhere.

**Expo push.** `ExpoPushSender.send()` sends batches of 100. `DeviceNotRegistered` triggers the
`onInvalidToken` cleanup, and rate-limited or 5xx batches are returned for retry.
`getReceipts()` (call about 15 minutes after sending) also cleans up invalid tokens.
`EXPO_ACCESS_TOKEN` is optional because Expo accepts unauthenticated sends unless *Enhanced push
security* is enabled. If you turn that on, set `EXPO_PUSH_SECURITY_ENABLED=true`. A missing token
then reports `requires_configuration` (`notifications.push.requiresConfiguration`).

## 9. Environment variables

| Variable                                                     | Package       | Notes                                                    |
| ------------------------------------------------------------ | ------------- | -------------------------------------------------------- |
| `OPENAI_API_KEY`                                             | ai            | Required for AI; missing → honest unavailable state      |
| `OPENAI_TEXT_MODEL`, `OPENAI_VISION_MODEL`, `OPENAI_EMBEDDING_MODEL` | ai    | Defaults gpt-6-luna / gpt-6-luna / text-embedding-3-small |
| `OPENAI_BASE_URL`                                            | ai            | Optional (proxy / data residency)                        |
| `OPENAI_REASONING_EFFORT`                                    | ai            | `minimal`/`low` (default)/`medium`/`high`/`none`         |
| `AI_FREE_DAILY_MESSAGES`, `AI_PRO_DAILY_MESSAGES`            | ai            | Usage limits                                             |
| `AI_FREE_MONTHLY_IMPORTS`, `AI_PRO_MONTHLY_IMPORTS`          | ai            | Usage limits                                             |
| `AI_FREE_DAILY_GENERATIONS`, `AI_PRO_DAILY_GENERATIONS`      | ai            | Flashcards/quizzes/plans (defaults 5 / 60)               |
| `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_RETRIES`, `AI_MAX_TOOL_ITERATIONS`, `AI_MAX_OUTPUT_TOKENS` | ai | Optional tuning                              |
| `AI_MODEL_PRICES`                                            | ai            | Optional JSON price table for cost accounting            |
| `EKLASE_INTEGRATION_ENABLED`                                 | integrations  | Default `false`                                          |
| `EKLASE_CLIENT_ID`, `EKLASE_CLIENT_SECRET`, `EKLASE_AUTHORIZE_URL`, `EKLASE_TOKEN_URL`, `EKLASE_API_BASE_URL`, `EKLASE_SCOPES` | integrations | Official values only |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_WRITE_ENABLED` | integrations | |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`, `MICROSOFT_CALENDAR_WRITE_ENABLED` | integrations | |
| `INTEGRATION_TOKEN_ENCRYPTION_KEY` (+ `_ID`, `_PREVIOUS`, `_PREVIOUS_ID`) | integrations | 32-byte base64 key                  |
| `EXPO_ACCESS_TOKEN`, `EXPO_PUSH_SECURITY_ENABLED`            | notifications |                                                          |
