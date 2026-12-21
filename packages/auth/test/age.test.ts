import { describe, expect, it } from "vitest";
import { checkAgeEligibility, digitalConsentAgeFor, DEFAULT_AGE_POLICY } from "../src";

const now = new Date("2026-09-01T10:00:00Z");

describe("checkAgeEligibility", () => {
  it("Latvian 16-year-old: eligible, no parental consent", () => {
    expect(checkAgeEligibility(2010, "LV", now)).toMatchObject({
      eligible: true,
      requiresParentalConsent: false,
      possibleAge: { min: 15, max: 16 },
      digitalConsentAge: 13,
    });
  });
  it("born 2013 in LV may be 12 → eligible but needs parental consent", () => {
    expect(checkAgeEligibility(2013, "LV", now)).toMatchObject({ eligible: true, requiresParentalConsent: true });
  });
  it("born 2014 is too young", () => {
    expect(checkAgeEligibility(2014, "lv", now)).toMatchObject({ eligible: false, reason: "too_young" });
  });
  it("uses the country's consent age (DE = 16)", () => {
    expect(checkAgeEligibility(2011, "DE", now)).toMatchObject({ eligible: true, requiresParentalConsent: true });
  });
  it("falls back to the GDPR default for unknown countries", () => {
    expect(digitalConsentAgeFor("ZZ")).toBe(16);
    expect(digitalConsentAgeFor(null)).toBe(DEFAULT_AGE_POLICY.defaultDigitalConsentAge);
  });
  it("rejects future and implausible birth years", () => {
    expect(checkAgeEligibility(2030, "LV", now).reason).toBe("invalid_birth_year");
    expect(checkAgeEligibility(1850, "LV", now).reason).toBe("invalid_birth_year");
    expect(checkAgeEligibility(2010.5, "LV", now).reason).toBe("invalid_birth_year");
  });
  it("honours a custom policy", () => {
    const policy = { ...DEFAULT_AGE_POLICY, minimumAge: 16 };
    expect(checkAgeEligibility(2012, "LV", now, policy).eligible).toBe(false);
  });
});
