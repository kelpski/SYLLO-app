import { describe, expect, it } from "vitest";

import { withBrand } from "../brand";
import { en, lv } from "../i18n/mobileCatalog";
import { translate } from "../i18n/translate";

describe("brand + Premium copy", () => {
  it("rewrites the brand name in one place", () => {
    expect(withBrand("Open Syllo to update", "Skeedo")).toBe("Open Skeedo to update");
    expect(withBrand("syllo://paywall", "Skeedo")).toBe("syllo://paywall");
    expect(withBrand("Open Syllo")).toBe("Open Syllo");
  });
  it("never says Pro or unlimited to students", () => {
    for (const cat of [en, lv] as Record<string, string>[]) {
      for (const [k, v] of Object.entries(cat)) {
        expect(v, k).not.toMatch(/\bPro\b/);
        if (k.startsWith("mobile.paywall") || k.startsWith("mobile.billing")) expect(v, k).not.toMatch(/\bunlimited\b|neierobežot/i);
      }
    }
    expect(translate("en", "subscription.plans.pro.name")).toBe("Premium");
    expect(translate("lv", "subscription.plans.pro.name")).toBe("Premium plāns");
    expect(translate("en", "subscription.upgrade")).toBe("Upgrade to Premium");
  });
  it("formats ICU plurals from the mobile catalogue", () => {
    expect(translate("en", "mobile.ai.impact.deletions", { count: 2 })).toBe("Deletes 2 items");
    expect(translate("lv", "mobile.ai.impact.deletions", { count: 1 })).toBe("Dzēš 1 vienumu");
  });
});
