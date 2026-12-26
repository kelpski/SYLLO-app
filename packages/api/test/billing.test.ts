import { describe, expect, it } from "vitest";
import {
  accessUntil,
  beginEvent,
  finishEvent,
  getEntitlements,
  handleRevenueCatEvent,
  handleStripeEvent,
  planPrices,
  recomputeEntitlements,
  requireEntitlement,
  signStripePayload,
  verifyRevenueCatAuth,
  verifyStripeSignature,
  yearlySavingPercent,
  type StripeEvent,
  type StripeSubscription,
} from "../src/server";
import { FakeDb } from "./fake-supabase";

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const t0 = new Date("2026-12-24T10:00:00Z");
const sec = (d: Date) => Math.floor(d.getTime() / 1000);
const days = (n: number) => new Date(t0.getTime() + n * 86_400_000);

function db() {
  return new FakeDb({ profiles: [{ user_id: U, timezone: "Europe/Riga", locale: "lv" }], billing_customers: [{ user_id: U, provider: "stripe", provider_customer_id: "cus_1" }] });
}

const stripeSub = (over: Partial<StripeSubscription> = {}): StripeSubscription => ({
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  metadata: { user_id: U },
  cancel_at_period_end: false,
  current_period_start: sec(t0),
  current_period_end: sec(days(30)),
  items: { data: [{ price: { id: "price_m", product: "prod_pro", recurring: { interval: "month" } } }] },
  ...over,
});
const evt = (id: string, type: string, created: Date, object: unknown): StripeEvent => ({ id, type, created: sec(created), data: { object: object as Record<string, unknown> } });

describe("Stripe webhook signature", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ id: "evt_1", type: "invoice.paid" });
  it("accepts a valid signature and rejects tampering, wrong secrets and old timestamps", async () => {
    const header = await signStripePayload(body, secret, sec(t0));
    expect(await verifyStripeSignature(body, header, secret, t0.getTime())).toBe(true);
    expect(await verifyStripeSignature(body + " ", header, secret, t0.getTime())).toBe(false);
    expect(await verifyStripeSignature(body, header, "whsec_other", t0.getTime())).toBe(false);
    expect(await verifyStripeSignature(body, header, secret, t0.getTime() + 10 * 60_000)).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, t0.getTime())).toBe(false);
    expect(await verifyStripeSignature(body, "t=1,v1=", secret, t0.getTime())).toBe(false);
  });
  it("RevenueCat auth must match exactly", async () => {
    expect(await verifyRevenueCatAuth("Bearer s3cret", "s3cret")).toBe(true);
    expect(await verifyRevenueCatAuth("s3cret", "s3cret")).toBe(true);
    expect(await verifyRevenueCatAuth("wrong", "s3cret")).toBe(false);
    expect(await verifyRevenueCatAuth(null, "s3cret")).toBe(false);
    expect(await verifyRevenueCatAuth("s3cret", null)).toBe(false);
  });
});

describe("Stripe events", () => {
  it("repeated deliveries are processed once (billing_events ledger)", async () => {
    const fake = db();
    const admin = fake.client(null);
    const first = await beginEvent(admin, { provider: "stripe", eventId: "evt_1", type: "customer.subscription.created", payload: {} });
    expect(first.duplicate).toBe(false);
    await finishEvent(admin, first.id, "processed");
    const again = await beginEvent(admin, { provider: "stripe", eventId: "evt_1", type: "customer.subscription.created", payload: {} });
    expect(again.duplicate).toBe(true);
    expect(fake.table("billing_events")).toHaveLength(1);
    // a failed attempt is retried
    const other = await beginEvent(admin, { provider: "stripe", eventId: "evt_2", type: "x", payload: {} });
    await finishEvent(admin, other.id, "failed", { error: "boom" });
    expect((await beginEvent(admin, { provider: "stripe", eventId: "evt_2", type: "x", payload: {} })).duplicate).toBe(false);
  });

  it("grants Pro, and an older out-of-order event never overwrites newer state", async () => {
    const fake = db();
    const deps = { admin: fake.client(null), api: null, graceDays: 7, now: t0 };
    await handleStripeEvent(deps, evt("evt_a", "customer.subscription.created", t0, stripeSub()));
    expect((await getEntitlements(fake.client(U), U, t0)).plan).toBe("pro");
    // newer: user cancels at period end
    await handleStripeEvent(deps, evt("evt_c", "customer.subscription.updated", days(2), stripeSub({ cancel_at_period_end: true })));
    // late delivery of an event created before the cancellation
    const late = await handleStripeEvent(deps, evt("evt_b", "customer.subscription.updated", days(1), stripeSub({ cancel_at_period_end: false })));
    expect(late).toMatchObject({ status: "ignored", reason: "stale_event" });
    const row = fake.table("subscriptions")[0]!;
    expect(row.cancel_at_period_end).toBe(true);
    expect(row.provider_event_at).toBe(days(2).toISOString());
  });

  it("payment failure keeps Pro through the grace period, then expires", async () => {
    const fake = db();
    const deps = { admin: fake.client(null), api: null, graceDays: 7, now: t0 };
    await handleStripeEvent(deps, evt("evt_a", "customer.subscription.created", t0, stripeSub({ current_period_end: sec(days(1)) })));
    await handleStripeEvent({ ...deps, now: days(1) }, evt("evt_f", "invoice.payment_failed", days(1), { subscription: "sub_1" }));
    const row = fake.table("subscriptions")[0]!;
    expect(row.status).toBe("past_due");
    expect(row.grace_period_ends_at).toBe(days(8).toISOString());
    expect((await getEntitlements(fake.client(U), U, days(5))).plan).toBe("pro");
    expect((await getEntitlements(fake.client(U), U, days(9))).plan).toBe("free");
    // a successful retry restores normal access
    await handleStripeEvent({ ...deps, now: days(3) }, evt("evt_p", "invoice.paid", days(3), { subscription: "sub_1" }));
    expect(fake.table("subscriptions")[0]!.status).toBe("active");
    expect(fake.table("subscriptions")[0]!.grace_period_ends_at).toBeNull();
  });

  it("ignores events for unknown users instead of granting anything", async () => {
    const fake = new FakeDb();
    const r = await handleStripeEvent({ admin: fake.client(null), api: null, graceDays: 7, now: t0 }, evt("e", "customer.subscription.created", t0, stripeSub({ metadata: {}, customer: "cus_x" })));
    expect(r).toMatchObject({ status: "ignored", reason: "unknown_user" });
    expect(fake.table("subscriptions")).toHaveLength(0);
  });
});

describe("cross-platform entitlements", () => {
  it("stays Pro while ANY provider grants it (Stripe ends, RevenueCat active)", async () => {
    const fake = db();
    const admin = fake.client(null);
    await handleStripeEvent({ admin, api: null, graceDays: 7, now: t0 }, evt("evt_s", "customer.subscription.created", t0, stripeSub()));
    await handleRevenueCatEvent({ admin, graceDays: 7, now: t0 }, { id: "rc_1", type: "INITIAL_PURCHASE", app_user_id: U, product_id: "syllo_pro_yearly", event_timestamp_ms: t0.getTime(), purchased_at_ms: t0.getTime(), expiration_at_ms: days(365).getTime(), original_transaction_id: "otx_1", store: "APP_STORE" });
    await handleStripeEvent({ admin, api: null, graceDays: 7, now: days(1) }, evt("evt_d", "customer.subscription.deleted", days(1), stripeSub({ status: "canceled", ended_at: sec(days(1)) })));
    const ents = await getEntitlements(fake.client(U), U, days(2));
    expect(ents.plan).toBe("pro");
    expect(fake.table("subscription_entitlements").filter((e) => e.source === "stripe" && e.is_active)).toHaveLength(0);
    // RevenueCat expiry then removes Pro
    await handleRevenueCatEvent({ admin, graceDays: 7, now: days(400) }, { id: "rc_2", type: "EXPIRATION", app_user_id: U, product_id: "syllo_pro_yearly", event_timestamp_ms: days(366).getTime(), expiration_at_ms: days(365).getTime(), original_transaction_id: "otx_1" });
    expect((await getEntitlements(fake.client(U), U, days(400))).plan).toBe("free");
  });

  it("RevenueCat: cancellation keeps access until expiry; billing issue uses the store's grace end; anonymous ids are ignored", async () => {
    const fake = db();
    const deps = { admin: fake.client(null), graceDays: 7, now: t0 };
    const base = { app_user_id: U, product_id: "syllo_pro_monthly", original_transaction_id: "otx_2" };
    await handleRevenueCatEvent(deps, { ...base, id: "a", type: "INITIAL_PURCHASE", event_timestamp_ms: t0.getTime(), expiration_at_ms: days(30).getTime() });
    await handleRevenueCatEvent(deps, { ...base, id: "b", type: "CANCELLATION", event_timestamp_ms: days(5).getTime(), expiration_at_ms: days(30).getTime(), cancel_reason: "UNSUBSCRIBE" });
    expect(accessUntil(fake.table("subscriptions")[0] as never, days(10)).active).toBe(true);
    expect(accessUntil(fake.table("subscriptions")[0] as never, days(31)).active).toBe(false);
    await handleRevenueCatEvent(deps, { ...base, id: "c", type: "UNCANCELLATION", event_timestamp_ms: days(6).getTime(), expiration_at_ms: days(30).getTime() });
    await handleRevenueCatEvent(deps, { ...base, id: "d", type: "BILLING_ISSUE", event_timestamp_ms: days(30).getTime(), grace_period_expiration_at_ms: days(46).getTime() });
    expect(fake.table("subscriptions")[0]!.grace_period_ends_at).toBe(days(46).toISOString());
    // stale RENEWAL from before the billing issue is ignored
    expect(await handleRevenueCatEvent(deps, { ...base, id: "e", type: "RENEWAL", event_timestamp_ms: days(29).getTime(), expiration_at_ms: days(60).getTime() })).toMatchObject({ reason: "stale_event" });
    expect(await handleRevenueCatEvent(deps, { ...base, id: "f", type: "INITIAL_PURCHASE", app_user_id: "$RCAnonymousID:abc", original_app_user_id: "$RCAnonymousID:abc", event_timestamp_ms: t0.getTime() })).toMatchObject({ status: "ignored" });
  });
});

describe("requireEntitlement", () => {
  it("free keys always pass; Pro keys need an active grant", async () => {
    const fake = db();
    const ctx = { supabase: fake.client(U), user: { id: U } };
    await expect(requireEntitlement(ctx, "tasks.unlimited", t0)).resolves.toBeNull();
    await expect(requireEntitlement(ctx, "practice_tests", t0)).rejects.toMatchObject({ code: "subscription_required" });
    fake.table("subscriptions").push({ id: "s", user_id: U, provider: "manual", provider_subscription_id: "m", plan: "pro", status: "active", current_period_end: days(10).toISOString(), created_at: t0.toISOString(), cancel_at_period_end: false });
    await recomputeEntitlements(fake.client(null), U, t0);
    await expect(requireEntitlement(ctx, "practice_tests", t0)).resolves.toMatchObject({ plan: "pro" });
    await expect(requireEntitlement(ctx, "practice_tests", days(11))).rejects.toMatchObject({ code: "subscription_required" });
  });
});

describe("plan prices", () => {
  it("computes the yearly saving from the configured prices", () => {
    expect(yearlySavingPercent(4.99, 39.99)).toBe(33);
    expect(planPrices({})).toMatchObject({ monthly: 4.99, yearly: 39.99, yearlySavingPercent: 33, yearlyPerMonth: 3.33 });
  });
});

describe("Free vs Premium split", () => {
  it("default limits: Free 10 messages / 10 imports / 1 study try a week; Premium 150 / 1000 (fair use) / 40 a day; env overrides", async () => {
    const { planLimits } = await import("../src/billing/plans");
    expect(planLimits({})).toEqual({ free: { dailyMessages: 10, monthlyImports: 10, dailyGenerations: 1, weeklyGenerations: 1 }, pro: { dailyMessages: 150, monthlyImports: 1000, dailyGenerations: 40, weeklyGenerations: 280 } });
    expect(planLimits({ AI_FREE_DAILY_MESSAGES: "8", AI_PRO_DAILY_GENERATIONS: "50" })).toMatchObject({ free: { dailyMessages: 8 }, pro: { dailyGenerations: 50 } });
  });

  it("Free has one basic widget and limited study help; Premium has every widget and full study help", async () => {
    const { PLAN_ENTITLEMENTS, WIDGETS_ENTITLEMENT, BASIC_WIDGET_ENTITLEMENT, PLAN_FEATURES } = await import("../src/billing/plans");
    expect(WIDGETS_ENTITLEMENT).toBe("widgets.premium");
    expect(PLAN_ENTITLEMENTS.free).toContain(BASIC_WIDGET_ENTITLEMENT);
    expect(PLAN_ENTITLEMENTS.free).not.toContain("widgets.premium");
    expect(PLAN_ENTITLEMENTS.pro).toContain("widgets.premium");
    expect(PLAN_FEATURES.find((f) => f.id === "widgets")).toMatchObject({ free: "basic", pro: true });
    expect(PLAN_FEATURES.find((f) => f.id === "studyTools")).toMatchObject({ free: "limited", pro: true, limit: "generation" });
    for (const core of ["tasks", "calendar", "reminders"]) expect(PLAN_FEATURES.find((f) => f.id === core)?.free).toBe(true);
  });

  it("free AI usage stops after the 10th message with subscription_required (upgrade card)", async () => {
    const { enforceUsage } = await import("../src/ai/usage");
    const { planLimits } = await import("../src/billing/plans");
    const fake = new FakeDb({ ai_usage: [{ id: "u1", user_id: U, usage_date: "2026-12-24", kind: "chat_message", request_count: 9 }] });
    const limits = { limits: planLimits({}) };
    await expect(enforceUsage(fake.client(null), U, "free", "message", limits, t0, "Europe/Riga")).resolves.toMatchObject({ allowed: true });
    fake.table("ai_usage")[0]!.request_count = 10;
    await expect(enforceUsage(fake.client(null), U, "free", "message", limits, t0, "Europe/Riga")).rejects.toMatchObject({ code: "subscription_required" });
    // Study help: one free try a week. A try 3 days ago still blocks; one 8 days ago does not.
    await expect(enforceUsage(fake.client(null), U, "free", "generation", limits, t0, "Europe/Riga")).resolves.toMatchObject({ allowed: true, period: "week" });
    fake.table("ai_usage").push({ id: "u2", user_id: U, usage_date: "2026-12-21", kind: "flashcard_generation", request_count: 1 });
    await expect(enforceUsage(fake.client(null), U, "free", "generation", limits, t0, "Europe/Riga")).rejects.toMatchObject({ code: "subscription_required" });
    fake.table("ai_usage")[1]!.usage_date = "2026-12-16";
    await expect(enforceUsage(fake.client(null), U, "free", "generation", limits, t0, "Europe/Riga")).resolves.toMatchObject({ allowed: true });
    await expect(enforceUsage(fake.client(null), U, "pro", "message", limits, t0, "Europe/Riga")).resolves.toMatchObject({ allowed: true });
  });

  it("billing status exposes the widgets flag", async () => {
    const { billingStatus, planLimits } = await import("../src/server");
    const fake = db();
    const free = await billingStatus({ db: fake.client(U), admin: fake.client(null), userId: U, timezone: "Europe/Riga", limits: planLimits({}), now: t0 });
    expect(free).toMatchObject({ plan: "free", widgets: false, studyGenerations: false, usage: { chat: { limit: 10 }, imports: { limit: 10 }, generations: { limit: 1, period: "week" } } });
    await handleStripeEvent({ admin: fake.client(null), api: null, graceDays: 7, now: t0 }, evt("evt_w", "customer.subscription.created", t0, stripeSub()));
    const pro = await billingStatus({ db: fake.client(U), admin: fake.client(null), userId: U, timezone: "Europe/Riga", limits: planLimits({}), now: t0 });
    expect(pro).toMatchObject({ plan: "pro", widgets: true, studyGenerations: true, usage: { chat: { limit: 150 } } });
    expect(pro.entitlements).toContain("widgets.premium");
  });
});
