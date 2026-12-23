/**
 * Plans, billing status mapping, gating and price maths. Pure — unit tested.
 *
 * Free keeps all core organisation (tasks, calendar, timetable, planning, focus, offline,
 * notifications, basic widgets, Smart Import within limits). Pro adds the items below (spec §22).
 * TODO(phase8): replace `PRO_FEATURES` with `PLAN_FEATURES` from `packages/api/src/billing/plans.ts`
 * once it is published (not present when this was written).
 */
export const PRO_FEATURES = ["higher_ai_limits", "advanced_planning", "ai_generation", "advanced_insights", "all_widgets", "higher_import_limits"] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];

/** Widgets free users get; the rest are Pro ("All widgets"). */
export const FREE_WIDGETS = ["today", "nextLesson", "deadlines", "progress"] as const;

export interface UsageMeter {
  limit: number | null;
  remaining: number | null;
}

export interface BillingStatus {
  plan: "free" | "pro";
  status: "active" | "trialing" | "past_due" | "in_grace_period" | "canceled" | "expired" | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  inGracePeriod: boolean;
  provider: "stripe" | "revenuecat" | null;
  entitlements: string[];
  usage: { chat: UsageMeter; imports: UsageMeter; generations: UsageMeter };
}

export type BillingState = "free" | "active" | "trialing" | "cancelling" | "past_due" | "grace" | "expired";

const meter = (v: unknown): UsageMeter => {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { limit: num(o.limit), remaining: num(o.remaining) };
};

const STATUSES = ["active", "trialing", "past_due", "in_grace_period", "canceled", "expired"] as const;

/** Normalises `GET /api/v1/billing/status` defensively (unknown values → safe defaults). */
export function mapBillingStatus(raw: unknown): BillingStatus {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const usage = o.usage && typeof o.usage === "object" ? (o.usage as Record<string, unknown>) : {};
  const status = (STATUSES as readonly string[]).includes(o.status as string) ? (o.status as BillingStatus["status"]) : null;
  return {
    plan: o.plan === "pro" ? "pro" : "free",
    status,
    periodEnd: typeof o.periodEnd === "string" ? o.periodEnd : null,
    cancelAtPeriodEnd: o.cancelAtPeriodEnd === true,
    inGracePeriod: o.inGracePeriod === true || status === "in_grace_period",
    provider: o.provider === "stripe" || o.provider === "revenuecat" ? o.provider : null,
    entitlements: Array.isArray(o.entitlements) ? o.entitlements.filter((e): e is string => typeof e === "string") : [],
    usage: { chat: meter(usage.chat), imports: meter(usage.imports), generations: meter(usage.generations) },
  };
}

/** One display state for the subscription UI. */
export function billingState(s: BillingStatus): BillingState {
  if (s.inGracePeriod) return "grace";
  if (s.status === "past_due") return "past_due";
  if (s.plan !== "pro") return s.status === "expired" || s.status === "canceled" ? "expired" : "free";
  if (s.cancelAtPeriodEnd || s.status === "canceled") return "cancelling";
  if (s.status === "trialing") return "trialing";
  return "active";
}

export function isPro(s: BillingStatus | null | undefined): boolean {
  return !!s && s.plan === "pro";
}

export type Gate = "allowed" | "upgrade" | "pending";

/**
 * The server (`/billing/status`) is the source of truth. RevenueCat's customer info is only an
 * optimistic hint right after a purchase, until the webhook updates the server ("pending").
 */
export function gate(feature: ProFeature | "core", status: BillingStatus | null | undefined, optimisticPro = false): Gate {
  if (feature === "core") return "allowed";
  if (isPro(status)) return "allowed";
  return optimisticPro ? "pending" : "upgrade";
}

export function isWidgetFree(id: string): boolean {
  return (FREE_WIDGETS as readonly string[]).includes(id);
}

/** Percentage saved by paying yearly vs. 12 × monthly (rounded down, null if no saving). */
export function yearlySavingPercent(monthlyPrice: number, yearlyPrice: number): number | null {
  if (!(monthlyPrice > 0) || !(yearlyPrice > 0)) return null;
  const pct = Math.floor((1 - yearlyPrice / (monthlyPrice * 12)) * 100);
  return pct > 0 ? pct : null;
}

/** Usage fraction for meters (0..1), or null when unlimited/unknown. */
export function usageFraction(m: UsageMeter): number | null {
  if (m.limit == null || m.remaining == null || m.limit <= 0) return null;
  return Math.min(1, Math.max(0, (m.limit - m.remaining) / m.limit));
}

export interface PackageLike {
  packageType: string;
  product: { price: number; priceString: string; currencyCode: string };
}

export function pickPackages<P extends PackageLike>(packages: readonly P[]): { monthly: P | null; yearly: P | null } {
  return {
    monthly: packages.find((p) => p.packageType === "MONTHLY") ?? null,
    yearly: packages.find((p) => p.packageType === "ANNUAL") ?? null,
  };
}
