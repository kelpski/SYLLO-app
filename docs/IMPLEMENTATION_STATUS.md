# Implementation status

Legend: ✅ built & tested locally · 🟡 partial · ⏳ not started · 🔒 blocked on external access/credentials

_Last updated: 24 Dec 2026, after Phase 8B (monitoring, shared rate limiter, security / accessibility / performance review)._

**How things were tested.** 1,014 unit tests across 13 packages and 10 SQL test files run against a
local PostgreSQL 16. Web and mobile were checked against a mock Supabase (and a mock OpenAI server
for web). **Nothing has yet run against a real Supabase project, a real OpenAI key, or on a real
phone.** See "Needed to go live" at the bottom.

## Phase 1 — Foundation
| Item | Status | Notes |
| --- | --- | --- |
| Monorepo (Turborepo, pnpm, TS strict) | ✅ | |
| Shared enums + DB enum parity check | ✅ | `@syllo/types` |
| Database schema, RLS, migrations (16) | ✅ | 52 tables; isolation tests across 40+ tables |
| Dev seed (demo student) | ✅ | refuses to run when `app.environment=production` |
| Design tokens, web UI kit, logo | ✅ | WCAG AA contrast enforced by tests |
| i18n (en, lv) | ✅ | ~1,400 keys; Latvian needs native-speaker review |
| Auth: email, Google, Apple, reset, verify, sign out everywhere, delete account | ✅ | web + mobile; providers show "not configured" until set up in Supabase |
| Onboarding (8 steps) | ✅ | web + mobile, writes real rows only |
| Themes (system/light/dark), reduced motion | ✅ | |

## Phase 2 — Core academic application
| Item | Status | Notes |
| --- | --- | --- |
| Home dashboard | ✅ | web + mobile |
| Subjects | ✅ | |
| Tasks: views, details, subtasks, bulk edit | ✅ | original instructions read-only |
| Calendar: day/3-day/week/month/agenda/timetable/workload | ✅ | drag only flexible own items |
| Priority engine | ✅ | deterministic, explained |
| Notifications | ✅ | planner + cron + Expo push; in-app popover |
| Cross-device sync (Realtime) | ✅ | |

## Phase 3 — Intelligent planning
| Item | Status | Notes |
| --- | --- | --- |
| Scheduler, conflicts, workload, free-time predictor | ✅ | |
| Rescheduling proposals with accept/undo | ✅ | never moves fixed/external events |
| Recovery mode, quick availability, backpack | ✅ | |

## Phase 4 — AI
| Item | Status | Notes |
| --- | --- | --- |
| Assistant (streaming, tools, confirmations, undo) | ✅ | 🔒 needs `OPENAI_API_KEY` to run for real |
| Natural-language task creation | ✅ | offline lexicon fallback |
| Smart Import (screenshots, PDF, text) + review + duplicates | ✅ | text/PDF text layer work without AI |
| Prompt-injection and PII safeguards | ✅ | |

## Phase 5 — Native mobile
| Item | Status | Notes |
| --- | --- | --- |
| Offline cache, mutation queue, conflict review | ✅ | |
| Focus timer + Live Activity | 🟡 | built; untested on device |
| Widgets (7 iOS, 4 Android) | 🟡 | built; untested on device |
| Push notifications | 🟡 | built; untested on device |
| Share extension | 🟡 | built behind `SYLLO_SHARE_INTENT=1`, needs one device build |
| Device calendar | 🟡 | built; untested on device |

## Phase 6 — Study environment
| Item | Status | Notes |
| --- | --- | --- |
| Document library, viewer, search, AI Q&A | ✅ | web; image text needs AI |
| Flashcards (SM-2), practice tests, exam prep | ✅ | web + mobile insights |
| Grades + simulator, analytics, insights | ✅ | |

## Phase 7 — Marketing website (`SYLLO-website`)
| Item | Status | Notes |
| --- | --- | --- |
| All sections, demos, legal drafts, SEO, en/lv | ✅ | live at https://kelpski.github.io/SYLLO-website/ |
| App links (Sign in / Get started) | 🔒 | need the web app deployed |

## Phase 8 — Monetisation & launch
| Item | Status | Notes |
| --- | --- | --- |
| Stripe / RevenueCat / entitlements | ⏳ | DB tables + `has_entitlement()` exist |
| Sentry (web + server, privacy scrubber) | ✅ | off until `NEXT_PUBLIC_SENTRY_DSN` is set; 🔒 needs a Sentry project. Mobile Sentry not done |
| Shared rate limiter (Postgres, hashed keys) | ✅ | migration 0016; automatic with the service-role key |
| Security review + fixes | ✅ | `docs/security/review-2026-12.md` — 15 fixed, 1 mitigated, 5 low-severity open; direct-to-storage uploads, full billing clean-up on deletion |
| Accessibility audit (axe, keyboard, reduced motion) | ✅ | `docs/accessibility/audit-2026-12.md` — 0 axe violations on 68 runs after fixes; manual screen-reader pass still needed |
| Performance (first-load JS) | 🟡 | markdown/KaTeX and ⌘K palette lazy (−127 KB gz on assignments/assistant); i18n catalogue split open |
| Go-live guide + env check | ✅ | `docs/deployment/GO_LIVE.md`, `apps/web/scripts/check-env.mjs` |

## Phase 9 — External integrations
| Item | Status | Notes |
| --- | --- | --- |
| Calendar file (.ics) import | ✅ | |
| Google Calendar | 🟡 | built; 🔒 needs OAuth credentials |
| Outlook | 🟡 | provider built; no UI flow yet |
| Google Classroom | ⏳ | possible today: needs Google OAuth verification + school admin approval |
| E-klase, Mykoob | 🔒 | no public API; need partnership agreements — see `docs/integrations/partner-outreach.md` |

## Live resources (Zerrlo, 24 Dec 2026)
| Resource | Where | State |
| --- | --- | --- |
| Marketing site | https://kelpski.github.io/SYLLO-website/ (moves to `/zerrlo-website/` after the GitHub repo rename; rebuild with the new base path) | live, Zerrlo-branded |
| Supabase project | `Zerrlo` (ref `zardwqwzrqhhglosoxyp`, eu-west-1) | 18 migrations applied, marked production; auth redirects for zerrlo.vercel.app and `zerrlo://` (old syllo ones kept during transition); built-in email only (2/hour, team members only) |
| Expo project | `@kelpsk1/zerrlo` (id `837d3f90-4b83-4495-a97f-2415db2b90b6`) | Android preview builds; EAS `preview` variables set. Old `@kelpsk1/syllo` can be deleted. |
| Web app + server API | https://zerrlo.vercel.app (Vercel project `zerrlo`, Hobby; old alias syllo-app.vercel.app still works) | live; AI configured (gpt-6-luna, needs OpenAI credit), payments, Google Calendar and Sentry not configured |
| Notifications job | Supabase pg_cron `zerrlo-notifications`, every 15 min | calls zerrlo.vercel.app `/api/v1/cron/notifications`; secret in Vault `syllo_cron_secret` |

## Project tooling
| Item | Status | Notes |
| --- | --- | --- |
| Discord change log | ✅ | `.github/workflows/discord-log.yml` posts every push; webhook in the `DISCORD_WEBHOOK_URL` repository secret |

## Needed to go live
- A Supabase project (run `supabase db push`, set `app.environment=production`, enable Google/Apple auth).
- `OPENAI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `INTEGRATION_TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`.
- Hosting for the web app (e.g. Vercel; the 15-minute cron needs Vercel Pro or `pg_cron`).
- Apple Developer and Google Play accounts; an EAS build to test on real phones.
- Legal review of privacy policy, terms, minors' consent; native Latvian review of copy.

## Items requiring legal review
- Lawful basis for processing minors' educational data (GDPR Art. 6/8; Latvia digital consent age 13).
- Parental consent flow for users below the consent age (currently blocked with a clear message).
- Data processing agreements: Supabase, OpenAI, Stripe, RevenueCat, Expo, Sentry, Vercel.
- Any school integration agreement (E-klase, Mykoob) before enabling sync.
- Whether the raw payment webhook log (`billing_events`) must be included in data exports; it is excluded today because the same billing state is exported via `subscriptions`.
- Draft Privacy Policy, Terms, Cookie Policy, Subscription terms on the marketing site.
