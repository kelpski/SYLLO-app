# Implementation status

Legend: ✅ done & tested · 🟡 partial / in progress · ⏳ not started · 🔒 blocked on external access/credentials

_Last updated: Phase 1 kick-off._

## Phase 1 — Foundation
| Item | Status | Notes |
| --- | --- | --- |
| Monorepo (Turborepo, pnpm, TS strict) | ✅ | `pnpm-workspace.yaml` catalog pins shared versions |
| Architecture / plan / env example | ✅ | ARCHITECTURE.md, DEVELOPMENT_PLAN.md, .env.example |
| Shared domain enums (`@syllo/types`) | ✅ | |
| Database schema + RLS + migrations | 🟡 | |
| Dev seed (demo student) | 🟡 | |
| RLS isolation tests | 🟡 | local Postgres 16 + auth shim |
| Design tokens + web UI kit | 🟡 | |
| i18n (en, lv) | 🟡 | |
| Web app shell + auth | 🟡 | |
| Mobile app shell + auth | 🟡 | |
| Onboarding (8 steps) | ⏳ | |
| Light / dark / system themes | 🟡 | |

## Phase 2 — Core academic application
| Item | Status | Notes |
| --- | --- | --- |
| Home dashboard (web + mobile) | ⏳ | |
| Subjects | ⏳ | |
| Tasks: views, details, subtasks | ⏳ | |
| Calendar views + manual events | ⏳ | |
| Priority engine | 🟡 | `@syllo/planning-engine` |
| Basic notifications | 🟡 | `@syllo/notifications` planner |
| Cross-device sync (Realtime) | ⏳ | |

## Phase 3 — Intelligent planning
| Item | Status | Notes |
| --- | --- | --- |
| Availability + scheduler + conflicts | 🟡 | engine |
| Rescheduling proposals + undo | 🟡 | engine |
| Workload forecasting, free-time predictor | 🟡 | engine |
| Planning UI | ⏳ | |

## Phase 4 — AI
| Item | Status | Notes |
| --- | --- | --- |
| AI provider abstraction + safety | 🟡 | `@syllo/ai` |
| Assistant tools + confirmation policy | 🟡 | |
| NL task creation | 🟡 | |
| Smart Import + review + duplicates | 🟡 | |
| Assistant UI | ⏳ | |

## Phase 5 — Native mobile
| Item | Status | Notes |
| --- | --- | --- |
| Offline cache + mutation queue | 🟡 | |
| Focus timer | 🟡 | |
| iOS / Android widgets | 🟡 | groundwork |
| Push notifications | ⏳ | |
| Share extension | ⏳ | |
| Live Activities | ⏳ | |

## Phase 6 — Study environment
| Item | Status | Notes |
| --- | --- | --- |
| Grades + simulator | 🟡 | engine |
| Spaced repetition | 🟡 | engine |
| Documents, flashcards, quizzes UI | ⏳ | |
| Recovery mode, backpack | 🟡 | engine |

## Phase 7 — Marketing website (`SYLLO-website`)
| Item | Status | Notes |
| --- | --- | --- |
| All 13 sections + footer + legal pages | 🟡 | |

## Phase 8 — Monetisation & launch
| Item | Status | Notes |
| --- | --- | --- |
| Stripe / RevenueCat / entitlements | ⏳ | |
| Sentry, privacy controls | ⏳ | |

## Phase 9 — External integrations
| Item | Status | Notes |
| --- | --- | --- |
| E-klase | 🔒 | needs official authorised access; flag-gated provider interface |
| Google Calendar / Outlook | 🟡 | requires OAuth credentials |
| Mykoob, Classroom, Teams, Moodle | ⏳ | planned |

## Items requiring legal review
- Lawful basis for processing minors' educational data (GDPR Art. 6/8; Latvia digital consent age 13).
- Parental consent flow for users below the consent age.
- Data processing agreements: Supabase, OpenAI, Stripe, RevenueCat, Expo, Sentry.
- Any school integration agreement (E-klase) before enabling sync.
- Draft Privacy Policy, Terms, Cookie Policy, Subscription terms on the marketing site.
