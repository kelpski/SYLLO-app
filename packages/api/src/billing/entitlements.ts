/**
 * Server-side entitlements. A student is Pro when ANY of their subscriptions (Stripe on the web,
 * RevenueCat on mobile) is currently active; entitlements are recomputed from ALL of the user's
 * subscriptions after every billing event, per provider source, so one provider expiring never
 * removes Pro granted by another.
 */
import type { SylloClient, Tables } from "@syllo/database";
import { ApiError } from "../errors";
import { isFreeEntitlement, PLAN_ENTITLEMENTS, PRO_ENTITLEMENTS, type Entitlement, type Plan } from "./plans";

export type SubscriptionRow = Tables<"subscriptions">;
type Source = SubscriptionRow["provider"];

/**
 * Until when a subscription grants access, or null when it grants nothing now.
 * - active / trialing → current period end (renews; null end = open-ended)
 * - canceled with cancel_at_period_end → until the paid period ends
 * - past_due / in_grace_period → until the grace period ends
 * - expired / ended → nothing
 */
export function accessUntil(sub: Pick<SubscriptionRow, "status" | "current_period_end" | "grace_period_ends_at" | "ended_at" | "cancel_at_period_end">, now: Date): { until: Date | null; active: boolean; inGrace: boolean } {
  const end = sub.current_period_end ? new Date(sub.current_period_end) : null;
  const grace = sub.grace_period_ends_at ? new Date(sub.grace_period_ends_at) : null;
  const t = now.getTime();
  if (sub.ended_at && Date.parse(sub.ended_at) <= t) return { until: null, active: false, inGrace: false };
  switch (sub.status) {
    case "active":
    case "trialing":
      if (end && end.getTime() <= t) {
        // Renewal not confirmed yet: a grace period (if any) still applies.
        return grace && grace.getTime() > t ? { until: grace, active: true, inGrace: true } : { until: null, active: false, inGrace: false };
      }
      return { until: end, active: true, inGrace: false };
    case "canceled":
      return end && end.getTime() > t ? { until: end, active: true, inGrace: false } : { until: null, active: false, inGrace: false };
    case "past_due":
    case "in_grace_period":
      return grace && grace.getTime() > t ? { until: grace, active: true, inGrace: true } : { until: null, active: false, inGrace: false };
    default:
      return { until: null, active: false, inGrace: false };
  }
}

/** Rewrites the user's entitlement rows for every provider source from all their subscriptions. */
export async function recomputeEntitlements(admin: SylloClient, userId: string, now = new Date()): Promise<{ plan: Plan; sources: Source[] }> {
  const { data: subs, error } = await admin.from("subscriptions").select("*").eq("user_id", userId);
  if (error) throw new Error(`billing.recompute: ${error.message}`);
  const bySource = new Map<Source, { until: Date | null; open: boolean; subscriptionId: string; since: string }>();
  for (const s of (subs ?? []) as SubscriptionRow[]) {
    if (s.plan !== "pro") continue;
    const a = accessUntil(s, now);
    if (!a.active) continue;
    const prev = bySource.get(s.provider);
    const open = a.until === null;
    if (!prev || open || (!prev.open && prev.until && a.until && a.until > prev.until)) bySource.set(s.provider, { until: a.until, open, subscriptionId: s.id, since: s.current_period_start ?? s.created_at });
  }
  const sources: Source[] = ["stripe", "revenuecat", "manual"];
  for (const source of sources) {
    const grant = bySource.get(source);
    if (grant) {
      const rows = PRO_ENTITLEMENTS.map((entitlement) => ({
        user_id: userId,
        entitlement,
        source,
        subscription_id: grant.subscriptionId,
        is_active: true,
        // never in the future, so the grant is usable immediately
        starts_at: new Date(Math.min(now.getTime(), Date.parse(grant.since) || now.getTime())).toISOString(),
        expires_at: grant.open ? null : grant.until!.toISOString(),
      }));
      const { error: upErr } = await admin.from("subscription_entitlements").upsert(rows, { onConflict: "user_id,entitlement,source" });
      if (upErr) throw new Error(`billing.entitlements: ${upErr.message}`);
    } else {
      await admin.from("subscription_entitlements").update({ is_active: false }).eq("user_id", userId).eq("source", source).eq("is_active", true);
    }
  }
  return { plan: bySource.size ? "pro" : "free", sources: [...bySource.keys()] };
}

export interface EntitlementSet {
  plan: Plan;
  keys: Entitlement[];
  /** Latest expiry across active grants (null = open-ended or free). */
  expiresAt: string | null;
}

/** Entitlements currently held (RLS client or service role scoped to the user). */
export async function getEntitlements(db: SylloClient, userId: string, now = new Date()): Promise<EntitlementSet> {
  const { data } = await db.from("subscription_entitlements").select("entitlement, starts_at, expires_at, is_active").eq("user_id", userId).eq("is_active", true);
  const t = now.getTime();
  const live = (data ?? []).filter((e) => Date.parse(e.starts_at) <= t && (!e.expires_at || Date.parse(e.expires_at) > t));
  const held = new Set(live.map((e) => e.entitlement));
  const plan: Plan = held.has("pro") ? "pro" : "free";
  const keys = [...new Set<Entitlement>([...PLAN_ENTITLEMENTS.free, ...(plan === "pro" ? PLAN_ENTITLEMENTS.pro : []), ...([...held].filter((k) => (PRO_ENTITLEMENTS as readonly string[]).includes(k)) as Entitlement[])])];
  const expiries = live.filter((e) => e.entitlement === "pro").map((e) => e.expires_at);
  const expiresAt = expiries.length === 0 || expiries.includes(null) ? null : expiries.sort().at(-1)!;
  return { plan, keys, expiresAt };
}

/**
 * Throws `subscription_required` unless the caller holds `key`. Free keys always pass. Uses the
 * request's own client (RLS: a student can only read their own entitlements).
 */
export async function requireEntitlement(ctx: { supabase: SylloClient; user: { id: string } }, key: Entitlement, now = new Date()): Promise<EntitlementSet | null> {
  if (isFreeEntitlement(key)) return null;
  const set = await getEntitlements(ctx.supabase, ctx.user.id, now);
  if (!set.keys.includes(key)) {
    throw new ApiError("subscription_required", "This feature is part of Werloo Premium.", { details: { entitlement: key, messageKey: "billing.proRequired" } });
  }
  return set;
}
