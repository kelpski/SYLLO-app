/**
 * Billing status mapping, gating and price helpers on top of the shared plan table
 * (`@syllo/api/plans`, docs/architecture/billing.md). Pure — unit tested.
 * Core organisation is free and never gated; Pro parts are checked by entitlement.
 */
import { PLAN_FEATURES, yearlySavingPercent as sharedSaving, type Entitlement, type PlanFeature } from "@syllo/api/plans";

export { PLAN_FEATURES, type PlanFeature };

/** Feature ids from the shared table. */
export type FeatureId = (typeof PLAN_FEATURES)[number]["id"];

export function featureEntitlement(id: string): Entitlement | null {
  return PLAN_FEATURES.find((f) => f.id === id)?.entitlement ?? null;
}

/**
 * The shared table gates widgets as a whole (`widgets`: basic vs advanced, entitlement
 * `widgets.premium`) without naming widgets, so the mobile split is: these stay free, the rest
 * (Recommendation, Weekly workload, Focus) need `widgets.premium`.
 */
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
export function hasEntitlement(status: BillingStatus | null | undefined, entitlement: Entitlement): boolean {
  if (!status) return false;
  return status.entitlements.includes(entitlement) || (status.plan === "pro" && (status.entitlements.length === 0 || status.entitlements.includes("pro")));
}

export function gate(feature: string, status: BillingStatus | null | undefined, optimisticPro = false): Gate {
  const entitlement = featureEntitlement(feature);
  if (!entitlement) return "allowed"; // free for everyone (or core)
  if (hasEntitlement(status, entitlement)) return "allowed";
  return optimisticPro ? "pending" : "upgrade";
}

export function isWidgetFree(id: string): boolean {
  return (FREE_WIDGETS as readonly string[]).includes(id);
}

/** Shared saving maths (whole %, floor); null when there is no saving to show. */
export function yearlySavingPercent(monthlyPrice: number, yearlyPrice: number): number | null {
  if (!(monthlyPrice > 0) || !(yearlyPrice > 0)) return null;
  const pct = sharedSaving(monthlyPrice, yearlyPrice);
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
