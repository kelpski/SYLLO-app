/**
 * Age eligibility for creating a Zerrlo account.
 *
 * Zerrlo only collects a birth *year* (data minimisation), so a user's exact age is ambiguous:
 * in year Y someone born in year B is either Y-B-1 or Y-B years old. We therefore:
 *
 * - allow sign-up when the user *can* have reached `minimumAge` (oldest possible age >= minimum);
 * - require verifiable parental consent whenever the user *might* still be below the digital
 *   consent age of their country (youngest possible age < consent age).
 *
 * ⚠️ LEGAL REVIEW REQUIRED. The defaults below reflect GDPR Art. 8 member-state choices as we
 * understand them (Latvia: 13, per the Personal Data Processing Law). They are configuration, not
 * legal advice, and must be confirmed by counsel before launch in each market.
 */

export interface AgePolicy {
  /** Absolute minimum age to hold an account (with parental consent where required). */
  minimumAge: number;
  /** Maximum plausible age; years older than this are treated as input mistakes. */
  maximumAge: number;
  /** GDPR Art. 8 digital consent age per ISO 3166-1 alpha-2 country code. */
  digitalConsentAge: Readonly<Record<string, number>>;
  /** Consent age used for countries not in the map (GDPR default). */
  defaultDigitalConsentAge: number;
}

export const DEFAULT_AGE_POLICY: AgePolicy = {
  minimumAge: 13,
  maximumAge: 120,
  defaultDigitalConsentAge: 16,
  digitalConsentAge: {
    LV: 13,
    LT: 14,
    EE: 13,
    FI: 13,
    SE: 13,
    DK: 13,
    NO: 13,
    IS: 13,
    BE: 13,
    PT: 13,
    MT: 13,
    GB: 13,
    PL: 16,
    DE: 16,
    NL: 16,
    IE: 16,
    LU: 16,
    HU: 16,
    RO: 16,
    SK: 16,
    HR: 16,
    AT: 14,
    BG: 14,
    CY: 14,
    IT: 14,
    ES: 14,
    CZ: 15,
    FR: 15,
    GR: 15,
    SI: 15,
  },
};

export type AgeIneligibleReason = "too_young" | "invalid_birth_year";

export interface AgeEligibility {
  eligible: boolean;
  requiresParentalConsent: boolean;
  reason?: AgeIneligibleReason;
  /** Youngest and oldest age the user can have today. */
  possibleAge: { min: number; max: number } | null;
  minimumAge: number;
  digitalConsentAge: number;
}

export function digitalConsentAgeFor(country: string | null | undefined, policy: AgePolicy = DEFAULT_AGE_POLICY): number {
  const code = (country ?? "").trim().toUpperCase();
  return policy.digitalConsentAge[code] ?? policy.defaultDigitalConsentAge;
}

export function checkAgeEligibility(
  birthYear: number,
  country: string | null | undefined,
  now: Date,
  policy: AgePolicy = DEFAULT_AGE_POLICY,
): AgeEligibility {
  const digitalConsentAge = digitalConsentAgeFor(country, policy);
  const base = { minimumAge: policy.minimumAge, digitalConsentAge };
  const currentYear = now.getUTCFullYear();

  if (!Number.isInteger(birthYear) || birthYear > currentYear || currentYear - birthYear > policy.maximumAge) {
    return { ...base, eligible: false, requiresParentalConsent: false, reason: "invalid_birth_year", possibleAge: null };
  }

  const max = currentYear - birthYear;
  const min = Math.max(0, max - 1);
  const possibleAge = { min, max };

  if (max < policy.minimumAge) {
    return { ...base, eligible: false, requiresParentalConsent: false, reason: "too_young", possibleAge };
  }

  return { ...base, eligible: true, requiresParentalConsent: min < digitalConsentAge, possibleAge };
}
