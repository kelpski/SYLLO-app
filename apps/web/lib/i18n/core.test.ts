import { describe, expect, it } from "vitest";
import { flattenKeys } from "@syllo/i18n";
import { createTranslator, EXTRA_MESSAGES, negotiateLocale } from "./core";

describe("i18n", () => {
  it("extra catalogues have identical keys in en and lv", () => {
    expect(flattenKeys(EXTRA_MESSAGES.lv).sort()).toEqual(flattenKeys(EXTRA_MESSAGES.en).sort());
  });
  it("formats ICU messages from the shared catalogue", () => {
    expect(createTranslator("en")("common.count.tasks", { count: 2 })).toBe("2 tasks");
    expect(createTranslator("lv")("nav.calendar")).toBe("Kalendārs");
  });
  it("extra keys take precedence and interpolate", () => {
    expect(createTranslator("en")("placeholder.title", { feature: "Focus" })).toContain("Focus");
  });
  it("falls back to English then to the key", () => {
    expect(createTranslator("en")("missing.key")).toBe("missing.key");
  });
  it("negotiates locales", () => {
    expect(negotiateLocale("en-GB,en;q=0.9")).toBe("en");
    expect(negotiateLocale("de-DE,lv;q=0.8")).toBe("lv");
    expect(negotiateLocale(null)).toBe("lv");
  });
  it("every auth error key used by @syllo/auth exists", async () => {
    const auth = await import("@syllo/auth");
    const t = createTranslator("en");
    for (const key of Object.values(auth.PASSWORD_ISSUE_MESSAGE)) expect(t(key)).not.toBe(key);
  });
});
