import { describe, expect, it } from "vitest";
import { createTranslator, interpolate, MESSAGES, negotiateLocale } from "./core";

function keys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe("i18n", () => {
  it("en and lv catalogues have identical keys", () => {
    expect(keys(MESSAGES.lv).sort()).toEqual(keys(MESSAGES.en).sort());
  });
  it("interpolates and falls back to the key", () => {
    expect(interpolate("Hi {name}", { name: "Anna" })).toBe("Hi Anna");
    expect(interpolate("Hi {name}")).toBe("Hi {name}");
    expect(createTranslator("en")("missing.key")).toBe("missing.key");
    expect(createTranslator("lv")("nav.calendar")).toBe("Kalendārs");
  });
  it("negotiates locales", () => {
    expect(negotiateLocale("en-GB,en;q=0.9")).toBe("en");
    expect(negotiateLocale("de-DE,lv;q=0.8,en;q=0.5")).toBe("lv");
    expect(negotiateLocale("fr")).toBe("lv");
    expect(negotiateLocale(null)).toBe("lv");
  });
  it("every auth error key used by @syllo/auth exists", async () => {
    const auth = await import("@syllo/auth");
    const t = createTranslator("en");
    for (const key of Object.values(auth.PASSWORD_ISSUE_MESSAGE)) expect(t(key)).not.toBe(key);
    for (const key of ["auth.errors.invalidCredentials", "auth.errors.emailInvalid", "auth.errors.termsRequired", "auth.errors.passwordMismatch", "auth.errors.providerNotConfigured", "auth.errors.unknown"]) {
      expect(t(key)).not.toBe(key);
    }
  });
});
