/** Billing status for the Settings → Subscription screen (web and mobile). */
import type { SylloClient } from "@syllo/database";
import { readUsageCounters } from "../ai/usage";
import { accessUntil, getEntitlements, type SubscriptionRow } from "./entitlements";
import { WIDGETS_ENTITLEMENT, type Entitlement, type Plan, type PlanLimits } from "./plans";

export interface UsageMeter {
  used: number;
  limit: number;
  remaining: number;
  period: "day" | "week" | "month";
}

export interface BillingStatus {
  plan: Plan;
  /** Status of the subscription that grants (or last granted) access; "none" on the free plan. */
  status: SubscriptionRow["status"] | "none";
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  inGracePeriod: boolean;
  graceEndsAt: string | null;
  provider: SubscriptionRow["provider"] | null;
  billingInterval: "month" | "year" | null;
  /** Other active subscriptions (e.g. both App Store and web) — the student may be paying twice. */
  overlapping: boolean;
  entitlements: Entitlement[];
  /** Home-screen widgets allowed (entitlement `widgets.premium`); Free has no widgets. */
  widgets: boolean;
  /** Premium-only AI study generation (flashcards, practice tests, revision plans). */
  studyGenerations: boolean;
  usage: { chat: UsageMeter; imports: UsageMeter; generations: UsageMeter };
}

const meter = (used: number, limit: number, period: UsageMeter["period"]): UsageMeter => ({ used, limit, remaining: Math.max(0, limit - used), period });

/**
 * `db` is the student's RLS client (subscriptions/entitlements are readable by their owner);
 * `admin` (service role) reads the usage counters when available.
 */
export async function billingStatus(input: { db: SylloClient; admin: SylloClient | null; userId: string; timezone: string; limits: Record<Plan, PlanLimits>; now?: Date }): Promise<BillingStatus> {
  const now = input.now ?? new Date();
  const [ents, subsRes] = await Promise.all([
    getEntitlements(input.db, input.userId, now),
    input.db.from("subscriptions").select("*").eq("user_id", input.userId).order("updated_at", { ascending: false }),
  ]);
  const subs = (subsRes.data ?? []) as SubscriptionRow[];
  const withAccess = subs.map((s) => ({ s, a: accessUntil(s, now) })).filter((x) => x.a.active);
  // Prefer the grant that lasts longest; a renewing one beats one that is cancelled.
  withAccess.sort((x, y) => Number(x.s.cancel_at_period_end) - Number(y.s.cancel_at_period_end) || (y.a.until?.getTime() ?? Infinity) - (x.a.until?.getTime() ?? Infinity));
  const current = withAccess[0]?.s ?? subs[0] ?? null;
  const currentAccess = current ? accessUntil(current, now) : null;
  const plan = ents.plan;
  const counters = input.admin ? await readUsageCounters(input.admin, input.userId, now, input.timezone) : { dailyMessages: 0, monthlyImports: 0, dailyGenerations: 0, weeklyGenerations: 0 };
  const l = input.limits[plan];
  return {
    plan,
    status: current ? current.status : "none",
    periodEnd: current?.current_period_end ?? null,
    cancelAtPeriodEnd: Boolean(current?.cancel_at_period_end),
    inGracePeriod: Boolean(currentAccess?.inGrace),
    graceEndsAt: currentAccess?.inGrace ? (current?.grace_period_ends_at ?? null) : null,
    provider: current?.provider ?? null,
    billingInterval: (current?.billing_interval as "month" | "year" | null) ?? null,
    overlapping: new Set(withAccess.map((x) => x.s.provider)).size > 1,
    entitlements: ents.keys,
    widgets: ents.keys.includes(WIDGETS_ENTITLEMENT),
    studyGenerations: ents.keys.includes("flashcards.advanced"),
    usage: {
      chat: meter(counters.dailyMessages, l.dailyMessages, "day"),
      imports: meter(counters.monthlyImports, l.monthlyImports, "month"),
      // Whichever study-help cap binds first: Free shows "this week", Premium "today".
      generations:
        l.weeklyGenerations - counters.weeklyGenerations <= l.dailyGenerations - counters.dailyGenerations
          ? meter(counters.weeklyGenerations, l.weeklyGenerations, "week")
          : meter(counters.dailyGenerations, l.dailyGenerations, "day"),
    },
  };
}
