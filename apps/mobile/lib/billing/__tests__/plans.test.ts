import { describe, expect, it, vi } from "vitest";

import { ApiError, errorFromResponse } from "../../apiErrors";
import { billingState, gate, isWidgetFree, mapBillingStatus, pickPackages, usageFraction, yearlySavingPercent } from "../plans";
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
  it("never gates core organisation and trusts the server for Pro", () => {
    expect(gate("core", free)).toBe("allowed");
    expect(gate("advanced_insights", free)).toBe("upgrade");
    expect(gate("advanced_insights", pro)).toBe("allowed");
    expect(gate("all_widgets", null)).toBe("upgrade");
  });
  it("treats RevenueCat as an optimistic hint until the webhook lands", () => {
    expect(gate("ai_generation", free, true)).toBe("pending");
  });
  it("keeps the basic widgets free", () => {
    expect(isWidgetFree("today")).toBe(true);
    expect(isWidgetFree("workload")).toBe(false);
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
