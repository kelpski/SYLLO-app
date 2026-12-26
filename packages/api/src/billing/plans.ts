/**
 * Werloo plans and entitlements. User-facing name of the paid plan: "Premium" (internal key `pro`). Client-safe: no server imports. Web, mobile and the
 * marketing site mirror `PLAN_FEATURES`; the server enforces entitlements with
 * `requireEntitlement` (billing/entitlements.ts) and never trusts client state.
 *
 * Rule: core organisation (tasks, calendar, timetable, imports, basic planning, reminders) is
 * FREE and must never require Pro.
 */

export const PLANS = ["free", "pro"] as const;
export type Plan = (typeof PLANS)[number];
export type BillingPeriod = "monthly" | "yearly";

/** Entitlement keys stored in `subscription_entitlements.entitlement` (regex ^[a-z][a-z0-9_.:-]{1,63}$). */
export const FREE_ENTITLEMENTS = [
  "tasks.unlimited",
  "calendar.basic",
  "priority.basic",
  "reminders.basic",
  "ai.limited",
  "imports.limited",
  "stats.basic",
  /** One small "Next test" home-screen widget. */
  "widgets.basic",
] as const;

export const PRO_ENTITLEMENTS = [
  "pro",
  "ai.extended",
  "scheduling.advanced",
  "workload.advanced",
  "exam_prep.personalised",
  "flashcards.advanced",
  "practice_tests",
  "documents.analysis",
  "grades.simulation",
  "analytics.advanced",
  "durations.personalised",
  /** ALL home-screen widgets, every size and the lock screen (Free gets only the small "Next test" widget). */
  "widgets.premium",
] as const;

/** Unlocks every home-screen widget. */
export const WIDGETS_ENTITLEMENT = "widgets.premium" as const;
/** Unlocks the free small "Next test" widget (every plan has it). */
export const BASIC_WIDGET_ENTITLEMENT = "widgets.basic" as const;

export type FreeEntitlement = (typeof FREE_ENTITLEMENTS)[number];
export type ProEntitlement = (typeof PRO_ENTITLEMENTS)[number];
export type Entitlement = FreeEntitlement | ProEntitlement;

export const PLAN_ENTITLEMENTS: Record<Plan, readonly Entitlement[]> = {
  free: FREE_ENTITLEMENTS,
  pro: [...FREE_ENTITLEMENTS, ...PRO_ENTITLEMENTS],
};

export const isFreeEntitlement = (key: string): key is FreeEntitlement => (FREE_ENTITLEMENTS as readonly string[]).includes(key);

/** Usage-limited counters (match @syllo/ai `UsageKind`). */
export type LimitKind = "message" | "import" | "generation";

export interface PlanFeature {
  /** i18n key suffix under `billing.features.` (web/mobile/marketing translate it). */
  id: string;
  /** What each plan gets: true, false, or a limit description key ("limited" / "extended"). */
  free: boolean | "limited" | "basic";
  pro: boolean | "extended" | "advanced";
  /** Entitlement the server checks for the Pro part (null = free for everyone). */
  entitlement: Entitlement | null;
  /** For limited features: which usage counter applies. */
  limit?: LimitKind;
}

/** The one shared comparison table. Keep in sync with docs/architecture/billing.md. */
export const PLAN_FEATURES: readonly PlanFeature[] = [
  { id: "tasks", free: true, pro: true, entitlement: null },
  { id: "calendar", free: true, pro: true, entitlement: null },
  { id: "imports", free: "limited", pro: "extended", entitlement: null, limit: "import" },
  { id: "priority", free: "basic", pro: "advanced", entitlement: null },
  { id: "reminders", free: true, pro: true, entitlement: null },
  { id: "widgets", free: "basic", pro: true, entitlement: "widgets.premium" },
  { id: "stats", free: "basic", pro: "advanced", entitlement: "analytics.advanced" },
  { id: "assistant", free: "limited", pro: "extended", entitlement: "ai.extended", limit: "message" },
  { id: "studyTools", free: "limited", pro: true, entitlement: "flashcards.advanced", limit: "generation" },
  { id: "autoScheduling", free: "basic", pro: "advanced", entitlement: "scheduling.advanced" },
  { id: "workloadForecast", free: "basic", pro: "advanced", entitlement: "workload.advanced" },
  { id: "examPrep", free: "limited", pro: true, entitlement: "exam_prep.personalised", limit: "generation" },
  { id: "practiceTests", free: "limited", pro: true, entitlement: "practice_tests", limit: "generation" },
  { id: "documentAnalysis", free: false, pro: true, entitlement: "documents.analysis" },
  { id: "gradeSimulation", free: false, pro: true, entitlement: "grades.simulation" },
  { id: "durationEstimates", free: "basic", pro: "advanced", entitlement: "durations.personalised" },
];

/** Free vs Pro horizons for features that exist in both plans. */
export const PLAN_HORIZONS = {
  /** Days ahead the planner may schedule. */
  schedulingDays: { free: 7, pro: 28 },
  /** Days of workload forecast. */
  workloadDays: { free: 14, pro: 56 },
} as const;

type Env = Readonly<Record<string, string | undefined>>;

const num = (env: Env, key: string, fallback: number) => {
  const v = Number(env[key]);
  return Number.isFinite(v) && v >= 0 && env[key]?.trim() ? v : fallback;
};

export interface PlanLimits {
  dailyMessages: number;
  monthlyImports: number;
  dailyGenerations: number;
  /** Study generations per rolling 7 days (Free: one try a week). */
  weeklyGenerations: number;
}

/** Defaults mirror @syllo/ai AI_DEFAULTS; overridden by AI_FREE_* / AI_PRO_* env. */
export function planLimits(env: Env): Record<Plan, PlanLimits> {
  return {
    free: {
      dailyMessages: num(env, "AI_FREE_DAILY_MESSAGES", 10),
      monthlyImports: num(env, "AI_FREE_MONTHLY_IMPORTS", 10),
      // Study help (flashcards, practice tests, revision plans): one try a week on Free.
      dailyGenerations: num(env, "AI_FREE_DAILY_GENERATIONS", 1),
      weeklyGenerations: num(env, "AI_FREE_WEEKLY_GENERATIONS", 1),
    },
    pro: {
      dailyMessages: num(env, "AI_PRO_DAILY_MESSAGES", 150),
      // A high fair-use cap that only stops abuse (shown as "up to 1,000 a month", never "unlimited").
      monthlyImports: num(env, "AI_PRO_MONTHLY_IMPORTS", 1000),
      dailyGenerations: num(env, "AI_PRO_DAILY_GENERATIONS", 40),
      weeklyGenerations: num(env, "AI_PRO_WEEKLY_GENERATIONS", 280),
    },
  };
}

export interface PlanPrices {
  currency: "EUR";
  monthly: number;
  yearly: number;
  /** Whole-number % saved by paying yearly instead of 12 × monthly. */
  yearlySavingPercent: number;
  yearlyPerMonth: number;
}

export function yearlySavingPercent(monthly: number, yearly: number): number {
  const full = monthly * 12;
  return full <= 0 ? 0 : Math.max(0, Math.floor(((full - yearly) / full) * 100));
}

/** Display prices (Stripe/App Store prices are the binding ones at checkout). */
export function planPrices(env: Env): PlanPrices {
  const monthly = num(env, "BILLING_PRO_MONTHLY_EUR", 4.99);
  const yearly = num(env, "BILLING_PRO_YEARLY_EUR", 39.99);
  return { currency: "EUR", monthly, yearly, yearlySavingPercent: yearlySavingPercent(monthly, yearly), yearlyPerMonth: Math.round((yearly / 12) * 100) / 100 };
}
