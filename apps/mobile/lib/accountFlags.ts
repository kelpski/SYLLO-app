/**
 * The web agent is adding store-subscription status to the deletion response; read it when
 * present (field names accepted defensively), otherwise rely on RevenueCat customer info.
 */
export function storeSubscriptionFlag(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const o = body as Record<string, unknown>;
  if (typeof o.storeSubscriptionActive === "boolean") return o.storeSubscriptionActive;
  if (Array.isArray(o.storeSubscriptions)) return o.storeSubscriptions.length > 0;
  const subs = o.subscriptions;
  if (Array.isArray(subs)) return subs.some((s) => s && typeof s === "object" && (s as { provider?: unknown }).provider === "revenuecat" && ["active", "trialing", "past_due", "in_grace_period"].includes(String((s as { status?: unknown }).status)));
  return false;
}
