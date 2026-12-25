/**
 * RevenueCat (App Store / Google Play) webhooks. `app_user_id` is the Supabase user id (the
 * mobile app logs in to RevenueCat with it). Authenticated by the shared `Authorization` value
 * configured in the RevenueCat dashboard (REVENUECAT_WEBHOOK_AUTH). Order-safe through
 * `subscriptions.provider_event_at` (event_timestamp_ms).
 */
import type { SylloClient } from "@syllo/database";
import { timingSafeEqualString } from "../crypto";
import { recomputeEntitlements, type SubscriptionRow } from "./entitlements";
import type { HandleResult } from "./stripe";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

export async function verifyRevenueCatAuth(header: string | null, expected: string | null): Promise<boolean> {
  if (!header || !expected) return false;
  const value = header.replace(/^Bearer\s+/i, "").trim();
  const want = expected.replace(/^Bearer\s+/i, "").trim();
  return timingSafeEqualString(value, want);
}

/**
 * Replay window for RevenueCat webhooks: RevenueCat signs nothing (static Authorization header),
 * so a captured request could be re-sent. Events older than `maxAgeHours` (default 72 h, enough
 * for RevenueCat's retries) or more than 5 minutes in the future are refused; within the window
 * the ledger's event-id dedupe stops repeats.
 */
export function revenueCatEventInWindow(eventTimestampMs: number, now: number, maxAgeHours: number): boolean {
  if (!Number.isFinite(eventTimestampMs)) return false;
  return eventTimestampMs >= now - maxAgeHours * 3_600_000 && eventTimestampMs <= now + 5 * 60_000;
}

export interface RevenueCatEvent {
  id: string;
  type: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  new_product_id?: string;
  entitlement_ids?: string[] | null;
  period_type?: "NORMAL" | "TRIAL" | "INTRO" | "PROMOTIONAL" | "PREPAID";
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  event_timestamp_ms: number;
  store?: string;
  environment?: "SANDBOX" | "PRODUCTION";
  original_transaction_id?: string | null;
  transaction_id?: string | null;
  cancel_reason?: string | null;
  expiration_reason?: string | null;
  transferred_from?: string[];
  transferred_to?: string[];
}

export interface RevenueCatDeps {
  admin: SylloClient;
  graceDays: number;
  now?: Date;
}

const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

function userIdOf(e: RevenueCatEvent): string | null {
  for (const id of [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])]) if (id && UUID.test(id)) return id;
  return null;
}

function subscriptionKey(e: RevenueCatEvent, userId: string): string {
  return (e.original_transaction_id || e.transaction_id || `${userId}:${e.product_id ?? "unknown"}`).slice(0, 255);
}

async function userExists(admin: SylloClient, userId: string): Promise<boolean> {
  const { data } = await admin.from("profiles").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(data);
}

export async function handleRevenueCatEvent(deps: RevenueCatDeps, e: RevenueCatEvent): Promise<HandleResult> {
  const { admin } = deps;
  const eventAt = new Date(e.event_timestamp_ms);

  if (e.type === "TEST") return { status: "ignored", userId: null, reason: "test_event" };

  if (e.type === "TRANSFER") {
    // Purchases moved between app users (e.g. restore on a new account): reassign rows, recompute both.
    const from = (e.transferred_from ?? []).filter((id) => UUID.test(id));
    const to = (e.transferred_to ?? []).find((id) => UUID.test(id)) ?? null;
    if (!to || !(await userExists(admin, to))) return { status: "ignored", userId: null, reason: "unknown_user" };
    if (from.length) {
      const { error } = await admin.from("subscriptions").update({ user_id: to, provider_event_at: eventAt.toISOString() }).eq("provider", "revenuecat").in("user_id", from);
      if (error) throw new Error(`revenuecat.transfer: ${error.message}`);
      // Entitlement rows reference the moved subscriptions: drop the old owner's grants first.
      await admin.from("subscription_entitlements").update({ is_active: false, subscription_id: null }).eq("source", "revenuecat").in("user_id", from);
      for (const id of from) await recomputeEntitlements(admin, id, deps.now);
    }
    await recomputeEntitlements(admin, to, deps.now);
    return { status: "processed", userId: to };
  }

  if (e.type === "SUBSCRIBER_ALIAS") {
    // Deprecated by RevenueCat; aliases do not change who owns a purchase in Werloo.
    return { status: "ignored", userId: userIdOf(e), reason: "alias_only" };
  }

  const userId = userIdOf(e);
  if (!userId) return { status: "ignored", userId: null, reason: "anonymous_user" };
  if (!(await userExists(admin, userId))) return { status: "ignored", userId: null, reason: "unknown_user" };

  const key = subscriptionKey(e, userId);
  const { data: existing } = await admin.from("subscriptions").select("*").eq("provider", "revenuecat").eq("provider_subscription_id", key).maybeSingle();
  const row = existing as SubscriptionRow | null;
  if (row && row.user_id !== userId) return { status: "ignored", userId, reason: "user_mismatch" };
  if (row?.provider_event_at && Date.parse(row.provider_event_at) > eventAt.getTime()) {
    await recomputeEntitlements(admin, userId, deps.now);
    return { status: "ignored", userId, reason: "stale_event" };
  }

  const base = {
    user_id: userId,
    provider: "revenuecat" as const,
    provider_customer_id: e.original_app_user_id ?? e.app_user_id ?? null,
    provider_subscription_id: key,
    plan: "pro" as const,
    product_id: (e.type === "PRODUCT_CHANGE" ? e.new_product_id ?? e.product_id : e.product_id) ?? row?.product_id ?? null,
    billing_interval: /year|annual/i.test(e.product_id ?? "") ? ("year" as const) : /month/i.test(e.product_id ?? "") ? ("month" as const) : (row?.billing_interval ?? null),
    current_period_start: iso(e.purchased_at_ms) ?? row?.current_period_start ?? null,
    current_period_end: iso(e.expiration_at_ms) ?? row?.current_period_end ?? null,
    provider_event_at: eventAt.toISOString(),
    metadata: { store: e.store ?? null, environment: e.environment ?? null },
  };

  let patch: Partial<SubscriptionRow>;
  switch (e.type) {
    case "INITIAL_PURCHASE":
    case "RENEWAL":
    case "UNCANCELLATION":
    case "PRODUCT_CHANGE":
    case "NON_RENEWING_PURCHASE":
      patch = { status: e.period_type === "TRIAL" ? "trialing" : "active", cancel_at_period_end: false, canceled_at: null, grace_period_ends_at: null, ended_at: null, trial_ends_at: e.period_type === "TRIAL" ? iso(e.expiration_at_ms) : null };
      break;
    case "CANCELLATION":
      // Auto-renew turned off (or refunded): access continues until expiration_at_ms.
      patch = { status: e.cancel_reason === "CUSTOMER_SUPPORT" && (e.expiration_at_ms ?? 0) <= eventAt.getTime() ? "expired" : "canceled", cancel_at_period_end: true, canceled_at: eventAt.toISOString() };
      break;
    case "BILLING_ISSUE":
      patch = { status: "past_due", grace_period_ends_at: iso(e.grace_period_expiration_at_ms) ?? row?.grace_period_ends_at ?? new Date(eventAt.getTime() + deps.graceDays * DAY_MS).toISOString() };
      break;
    case "EXPIRATION":
      patch = { status: "expired", ended_at: iso(e.expiration_at_ms) ?? eventAt.toISOString(), grace_period_ends_at: null };
      break;
    default:
      return { status: "ignored", userId, reason: "unhandled_type" };
  }

  const { error } = await admin.from("subscriptions").upsert({ ...base, ...patch } as never, { onConflict: "provider,provider_subscription_id" });
  if (error) throw new Error(`revenuecat.subscription: ${error.message}`);
  await admin.from("billing_customers").upsert({ user_id: userId, provider: "revenuecat", provider_customer_id: (e.original_app_user_id ?? userId).slice(0, 255) }, { onConflict: "user_id,provider" });
  await recomputeEntitlements(admin, userId, deps.now);
  return { status: "processed", userId };
}
