import { describe, expect, it, vi } from "vitest";

import { ApiError, errorFromResponse } from "../../apiErrors";
import { PLAN_FEATURES, billingState, gate, isPremiumOnlyMeter, mapBillingStatus, widgetsAllowed, pickPackages, usageFraction, yearlySavingPercent } from "../plans";
import { onSubscriptionRequired } from "../upgradeBus";

describe("billing status mapping", () => {
  it("normalises the server payload defensively", () => {
    const s = mapBillingStatus({
      plan: "pro", status: "active", periodEnd: "2027-01-21T00:00:00Z", cancelAtPeriodEnd: false, inGracePeriod: false,
      provider: "revenuecat", entitlements: ["pro", 5], usage: { chat: { limit: 200, remaining: 150 }, imports: { limit: null, remaining: null } },
    });
    expect(s).toMatchObject({ plan: "pro", provider: "revenuecat", entitlements: ["pro"], usage: { chat: { limit: 200, remaining: 150 }, generations: { limit: null } } });
    expect(mapBillingStatus(null)).toMatchObject({ plan: "free", status: null, provider: null });
    expect(mapBillingStatus({ plan: "gold", status: "weird" })).toMatchObject({ plan: "free", status: null });
  });

  it("derives one display state", () => {
    expect(billingState(mapBillingStatus({ plan: "free" }))).toBe("free");
    expect(billingState(mapBillingStatus({ plan: "pro", status: "trialing" }))).toBe("trialing");
    expect(billingState(mapBillingStatus({ plan: "pro", status: "active", cancelAtPeriodEnd: true }))).toBe("cancelling");
    expect(billingState(mapBillingStatus({ plan: "pro", status: "in_grace_period" }))).toBe("grace");
    expect(billingState(mapBillingStatus({ plan: "free", status: "past_due" }))).toBe("past_due");
    expect(billingState(mapBillingStatus({ plan: "free", status: "expired" }))).toBe("expired");
  });
});

describe("gating", () => {
  const free = mapBillingStatus({ plan: "free" });
  const pro = mapBillingStatus({ plan: "pro", status: "active" });
  it("never gates core organisation and checks Pro by shared entitlement", () => {
    for (const core of ["tasks", "calendar", "imports", "priority", "reminders"]) expect(gate(core, free)).toBe("allowed");
    expect(gate("stats", free)).toBe("upgrade");
    expect(gate("stats", pro)).toBe("allowed");
    expect(gate("widgets", null)).toBe("upgrade");
    const partial = mapBillingStatus({ plan: "free", entitlements: ["widgets.premium"] });
    expect(gate("widgets", partial)).toBe("allowed");
    expect(gate("gradeSimulation", partial)).toBe("upgrade");
    expect(gate("gradeSimulation", mapBillingStatus({ plan: "pro", entitlements: ["pro"] }))).toBe("allowed");
  });
  it("every shared feature with an entitlement is gated for free users", () => {
    for (const f of PLAN_FEATURES) expect(gate(f.id, free)).toBe(f.entitlement ? "upgrade" : "allowed");
  });
  it("treats RevenueCat as an optimistic hint until the webhook lands", () => {
    expect(gate("studyTools", free, true)).toBe("pending");
  });
  it("keeps the basic widgets free", () => {
    // ALL widgets are Premium now.
    expect(widgetsAllowed(mapBillingStatus({ plan: "free", entitlements: [] }))).toBe(false);
    expect(widgetsAllowed(mapBillingStatus({ plan: "free", widgets: true }))).toBe(true);
    expect(widgetsAllowed(mapBillingStatus({ plan: "pro", entitlements: ["pro", "widgets.premium"], widgets: true }))).toBe(true);
    expect(widgetsAllowed(null)).toBe(false);
  });
  it("routes subscription_required API errors to the upgrade sheet", () => {
    const l = vi.fn();
    const off = onSubscriptionRequired(l);
    const e = errorFromResponse(402, { error: { code: "subscription_required", message: "Pro" } }, { get: () => null });
    expect(e).toBeInstanceOf(ApiError);
    expect(l).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("prices", () => {
  it("computes the yearly saving", () => {
    expect(yearlySavingPercent(4.99, 39.99)).toBe(33);
    expect(yearlySavingPercent(4.99, 59.88)).toBeNull();
    expect(yearlySavingPercent(0, 10)).toBeNull();
  });
  it("picks monthly and yearly packages and usage fractions", () => {
    const p = (t: string) => ({ packageType: t, product: { price: 1, priceString: "€1", currencyCode: "EUR" } });
    expect(pickPackages([p("ANNUAL"), p("MONTHLY")])).toMatchObject({ monthly: { packageType: "MONTHLY" }, yearly: { packageType: "ANNUAL" } });
    expect(usageFraction({ limit: 20, remaining: 5 })).toBe(0.75);
    expect(usageFraction({ limit: null, remaining: null })).toBeNull();
  });
});

describe("priority recalculation timing", async () => {
  const { recalcDelayMs } = await import("../../planning/recalcDelay");
  it("schedules the next recalculation at nextChangeAt (clamped)", () => {
    const now = Date.parse("2026-12-21T10:00:00Z");
    expect(recalcDelayMs("2026-12-21T11:00:00Z", now)).toBe(3_605_000);
    expect(recalcDelayMs("2026-12-21T10:00:10Z", now)).toBe(60_000);
    expect(recalcDelayMs("2026-12-25T10:00:00Z", now)).toBe(12 * 3_600_000);
    expect(recalcDelayMs(null, now)).toBeNull();
    expect(recalcDelayMs("nope", now)).toBeNull();
  });
});


describe("new free limits from /billing/status", () => {
  it("reads used/limit/period and flags Premium-only generations", () => {
    const st = mapBillingStatus({ plan: "free", widgets: false, studyGenerations: false, usage: { chat: { used: 2, limit: 5, remaining: 3, period: "day" }, imports: { used: 3, limit: 3, remaining: 0, period: "month" }, generations: { used: 0, limit: 0, remaining: 0, period: "day" } } });
    expect(st.usage.chat).toEqual({ used: 2, limit: 5, remaining: 3, period: "day" });
    expect(st.usage.imports.period).toBe("month");
    expect(isPremiumOnlyMeter(st.usage.generations)).toBe(true);
    expect(isPremiumOnlyMeter(st.usage.chat)).toBe(false);
    expect(st.widgets).toBe(false);
    expect(st.studyGenerations).toBe(false);
  });
});
