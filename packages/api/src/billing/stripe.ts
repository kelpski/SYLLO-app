/**
 * Stripe (web payments): REST client over fetch, webhook signature verification and event
 * handling. Webhooks are idempotent (billing_events ledger) and order-safe: each subscription row
 * stores the `created` time of the newest event applied, and older events are ignored.
 */
import type { SylloClient } from "@syllo/database";
import { hmacSha256Hex, timingSafeEqualString } from "../crypto";
import type { StripeConfig } from "./config";
import { recomputeEntitlements, type SubscriptionRow } from "./entitlements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

// ── signature ───────────────────────────────────────────────────────────────

/** Verifies `Stripe-Signature` (t=…,v1=…) over the RAW body, within `toleranceSec`. */
export async function verifyStripeSignature(rawBody: string, header: string | null, secret: string, now = Date.now(), toleranceSec = 300): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSec) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
  for (const s of sigs) if (await timingSafeEqualString(s, expected)) return true;
  return false;
}

/** Test helper / local tooling: builds a valid header. */
export async function signStripePayload(rawBody: string, secret: string, timestampSec = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${timestampSec},v1=${await hmacSha256Hex(secret, `${timestampSec}.${rawBody}`)}`;
}

// ── REST client ─────────────────────────────────────────────────────────────

export interface StripeApi {
  createCustomer(input: { email: string | null; userId: string }): Promise<{ id: string }>;
  createCheckoutSession(input: { customer: string; userId: string; price: string; successUrl: string; cancelUrl: string; locale: "lv" | "en" }): Promise<{ id: string; url: string }>;
  createPortalSession(input: { customer: string; returnUrl: string }): Promise<{ url: string }>;
  retrieveSubscription(id: string): Promise<StripeSubscription>;
  /** Immediate cancellation (used when a student deletes their account). */
  cancelSubscription(id: string): Promise<StripeSubscription>;
  /** Permanently deletes the customer (email, name, payment methods) at Stripe. */
  deleteCustomer(id: string): Promise<{ id: string; deleted: boolean }>;
}

function form(data: Record<string, string | number | boolean | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) if (v !== undefined) p.append(k, String(v));
  return p.toString();
}

export function createStripeApi(config: StripeConfig, fetchFn: typeof fetch = fetch): StripeApi | null {
  if (!config.secretKey) return null;
  const call = async <T>(method: "GET" | "POST" | "DELETE", path: string, body?: string, idempotencyKey?: string): Promise<T> => {
    const res = await fetchFn(`${config.apiBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.secretKey}`,
        "content-type": "application/x-www-form-urlencoded",
        "stripe-version": "2024-06-20",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      ...(body ? { body } : {}),
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok || !json) throw new Error(`stripe ${path}: ${res.status} ${json?.error?.message ?? ""}`.trim());
    return json;
  };
  return {
    createCustomer: ({ email, userId }) => call("POST", "/v1/customers", form({ email: email ?? undefined, "metadata[user_id]": userId }), `customer-${userId}`),
    createCheckoutSession: ({ customer, userId, price, successUrl, cancelUrl, locale }) =>
      call("POST", "/v1/checkout/sessions", form({
        mode: "subscription",
        customer,
        client_reference_id: userId,
        "line_items[0][price]": price,
        "line_items[0][quantity]": 1,
        "subscription_data[metadata][user_id]": userId,
        "metadata[user_id]": userId,
        success_url: successUrl,
        cancel_url: cancelUrl,
        allow_promotion_codes: true,
        locale,
      })),
    createPortalSession: ({ customer, returnUrl }) => call("POST", "/v1/billing_portal/sessions", form({ customer, return_url: returnUrl })),
    retrieveSubscription: (id) => call("GET", `/v1/subscriptions/${encodeURIComponent(id)}`),
    cancelSubscription: (id) => call("DELETE", `/v1/subscriptions/${encodeURIComponent(id)}`),
    deleteCustomer: (id) => call("DELETE", `/v1/customers/${encodeURIComponent(id)}`),
  };
}

// ── events ──────────────────────────────────────────────────────────────────

export interface StripeSubscription {
  id: string;
  customer: string;
  status: "active" | "trialing" | "past_due" | "unpaid" | "canceled" | "incomplete" | "incomplete_expired" | "paused";
  metadata?: Record<string, string>;
  cancel_at_period_end?: boolean;
  canceled_at?: number | null;
  ended_at?: number | null;
  trial_end?: number | null;
  current_period_start?: number;
  current_period_end?: number;
  items?: { data: Array<{ current_period_start?: number; current_period_end?: number; price?: { id: string; product?: string; recurring?: { interval?: string } } }> };
}

export interface StripeEvent {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
}

export interface StripeHandlerDeps {
  admin: SylloClient;
  api: StripeApi | null;
  graceDays: number;
  now?: Date;
}

export type HandleResult = { status: "processed" | "ignored"; userId: string | null; reason?: string };

const iso = (sec: number | null | undefined) => (sec ? new Date(sec * 1000).toISOString() : null);

async function userForCustomer(admin: SylloClient, customer: string | null | undefined): Promise<string | null> {
  if (!customer) return null;
  const { data } = await admin.from("billing_customers").select("user_id").eq("provider", "stripe").eq("provider_customer_id", customer).maybeSingle();
  return data?.user_id ?? null;
}

async function rememberCustomer(admin: SylloClient, userId: string, customer: string) {
  await admin.from("billing_customers").upsert({ user_id: userId, provider: "stripe", provider_customer_id: customer }, { onConflict: "user_id,provider" });
}

async function existingRow(admin: SylloClient, subscriptionId: string): Promise<SubscriptionRow | null> {
  const { data } = await admin.from("subscriptions").select("*").eq("provider", "stripe").eq("provider_subscription_id", subscriptionId).maybeSingle();
  return (data as SubscriptionRow | null) ?? null;
}

const isStale = (row: SubscriptionRow | null, eventAt: Date) => Boolean(row?.provider_event_at && Date.parse(row.provider_event_at) > eventAt.getTime());

/** Applies a full Stripe subscription object (from an event or a fresh retrieve). */
export async function applyStripeSubscription(deps: StripeHandlerDeps, sub: StripeSubscription, eventAt: Date, hint: { userId?: string | null } = {}): Promise<HandleResult> {
  const { admin } = deps;
  const metaUser = sub.metadata?.user_id && UUID.test(sub.metadata.user_id) ? sub.metadata.user_id : null;
  const userId = hint.userId ?? metaUser ?? (await userForCustomer(admin, sub.customer));
  if (!userId) return { status: "ignored", userId: null, reason: "unknown_user" };
  const row = await existingRow(admin, sub.id);
  if (row && row.user_id !== userId) return { status: "ignored", userId, reason: "user_mismatch" };
  if (isStale(row, eventAt)) {
    await recomputeEntitlements(admin, userId, deps.now);
    return { status: "ignored", userId, reason: "stale_event" };
  }
  const item = sub.items?.data?.[0];
  const periodStart = sub.current_period_start ?? item?.current_period_start;
  const periodEnd = sub.current_period_end ?? item?.current_period_end;
  let status: SubscriptionRow["status"];
  let grace: string | null = null;
  let endedAt = iso(sub.ended_at);
  switch (sub.status) {
    case "active":
      status = "active";
      break;
    case "trialing":
      status = "trialing";
      break;
    case "past_due":
    case "unpaid":
      status = "past_due";
      grace = row?.grace_period_ends_at ?? new Date(eventAt.getTime() + deps.graceDays * DAY_MS).toISOString();
      break;
    case "incomplete":
      status = "past_due"; // first payment not completed: no access, no grace
      break;
    case "incomplete_expired":
      status = "expired";
      endedAt ??= eventAt.toISOString();
      break;
    default:
      status = "canceled";
      endedAt ??= eventAt.toISOString();
  }
  await rememberCustomer(admin, userId, sub.customer);
  const { error } = await admin.from("subscriptions").upsert(
    {
      user_id: userId,
      provider: "stripe",
      provider_customer_id: sub.customer,
      provider_subscription_id: sub.id,
      plan: "pro",
      status,
      product_id: item?.price?.product ?? null,
      price_id: item?.price?.id ?? null,
      billing_interval: item?.price?.recurring?.interval === "year" ? "year" : item?.price?.recurring?.interval === "month" ? "month" : null,
      current_period_start: iso(periodStart),
      current_period_end: iso(periodEnd),
      trial_ends_at: iso(sub.trial_end),
      grace_period_ends_at: grace,
      cancel_at_period_end: Boolean(sub.cancel_at_period_end),
      canceled_at: iso(sub.canceled_at),
      ended_at: endedAt,
      provider_event_at: eventAt.toISOString(),
    },
    { onConflict: "provider,provider_subscription_id" },
  );
  if (error) throw new Error(`stripe.subscription: ${error.message}`);
  await recomputeEntitlements(admin, userId, deps.now);
  return { status: "processed", userId };
}

/** Routes one verified Stripe event. Throws on transient failures (Stripe then retries). */
export async function handleStripeEvent(deps: StripeHandlerDeps, event: StripeEvent): Promise<HandleResult> {
  const { admin } = deps;
  const eventAt = new Date(event.created * 1000);
  const obj = event.data.object;
  switch (event.type) {
    case "checkout.session.completed": {
      if (obj.mode !== "subscription") return { status: "ignored", userId: null, reason: "not_subscription" };
      const ref = typeof obj.client_reference_id === "string" && UUID.test(obj.client_reference_id) ? obj.client_reference_id : null;
      const customer = typeof obj.customer === "string" ? obj.customer : null;
      const userId = ref ?? (await userForCustomer(admin, customer));
      if (!userId) return { status: "ignored", userId: null, reason: "unknown_user" };
      if (customer) await rememberCustomer(admin, userId, customer);
      const subId = typeof obj.subscription === "string" ? obj.subscription : null;
      if (!subId || !deps.api) return { status: "processed", userId, reason: "awaiting_subscription_event" };
      return applyStripeSubscription(deps, await deps.api.retrieveSubscription(subId), eventAt, { userId });
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      return applyStripeSubscription(deps, obj as unknown as StripeSubscription, eventAt);
    case "invoice.payment_failed":
    case "invoice.paid":
    case "invoice.payment_succeeded": {
      const subId = typeof obj.subscription === "string" ? obj.subscription : ((obj.parent as { subscription_details?: { subscription?: string } } | undefined)?.subscription_details?.subscription ?? null);
      if (!subId) return { status: "ignored", userId: null, reason: "no_subscription" };
      const row = await existingRow(admin, subId);
      if (!row) {
        // Subscription not seen yet: fetch it so the order of deliveries does not matter.
        if (deps.api) return applyStripeSubscription(deps, await deps.api.retrieveSubscription(subId), eventAt);
        return { status: "ignored", userId: null, reason: "unknown_subscription" };
      }
      if (isStale(row, eventAt)) return { status: "ignored", userId: row.user_id, reason: "stale_event" };
      const patch =
        event.type === "invoice.payment_failed"
          ? { status: "past_due" as const, grace_period_ends_at: row.grace_period_ends_at ?? new Date(eventAt.getTime() + deps.graceDays * DAY_MS).toISOString() }
          : { status: row.status === "canceled" || row.status === "expired" ? row.status : ("active" as const), grace_period_ends_at: null };
      const { error } = await admin.from("subscriptions").update({ ...patch, provider_event_at: eventAt.toISOString() }).eq("id", row.id);
      if (error) throw new Error(`stripe.invoice: ${error.message}`);
      // Paid invoices move the period forward: refresh from Stripe when possible.
      if (event.type !== "invoice.payment_failed" && deps.api) {
        try {
          return await applyStripeSubscription(deps, await deps.api.retrieveSubscription(subId), eventAt, { userId: row.user_id });
        } catch {
          /* fall through: status already updated */
        }
      }
      await recomputeEntitlements(admin, row.user_id, deps.now);
      return { status: "processed", userId: row.user_id };
    }
    default:
      return { status: "ignored", userId: null, reason: "unhandled_type" };
  }
}
