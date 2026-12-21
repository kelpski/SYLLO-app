/**
 * Pure sign-up / sign-in validation. Returns i18n keys (see lib/i18n.ts), not sentences.
 * TODO(stage2): replace with the shared Zod schemas + age-gating rules from `@syllo/auth`.
 */
export const MIN_AGE = 13; // GDPR digital-consent age in Latvia
export const MAX_AGE = 100;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // bcrypt limit used by Supabase Auth

export type ValidationKey =
  | "validation.emailRequired"
  | "validation.emailInvalid"
  | "validation.passwordShort"
  | "validation.passwordLong"
  | "validation.passwordWeak"
  | "validation.passwordMismatch"
  | "validation.nameRequired"
  | "validation.nameLong"
  | "validation.birthYearInvalid"
  | "validation.tooYoung"
  | "validation.consentRequired";

export function validateEmail(email: string): ValidationKey | null {
  const v = email.trim();
  if (!v) return "validation.emailRequired";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? null : "validation.emailInvalid";
}

export function validatePassword(password: string): ValidationKey | null {
  if (password.length < PASSWORD_MIN) return "validation.passwordShort";
  if (password.length > PASSWORD_MAX) return "validation.passwordLong";
  if (!/[A-Za-zĀ-ž]/.test(password) || !/\d/.test(password)) return "validation.passwordWeak";
  return null;
}

export function validatePreferredName(name: string): ValidationKey | null {
  const v = name.trim();
  if (!v) return "validation.nameRequired";
  return v.length > 40 ? "validation.nameLong" : null;
}

/**
 * Birth year check. Only the year is collected (data minimisation), so a student is accepted
 * from the calendar year they turn 13.
 */
export function validateBirthYear(input: string | number, now = new Date()): ValidationKey | null {
  const year = typeof input === "number" ? input : Number.parseInt(String(input).trim(), 10);
  const current = now.getFullYear();
  if (!Number.isInteger(year) || String(year).length !== 4) return "validation.birthYearInvalid";
  const age = current - year;
  if (age > MAX_AGE || age < 0) return "validation.birthYearInvalid";
  if (age < MIN_AGE) return "validation.tooYoung";
  return null;
}

/** 0–4 strength meter for the sign-up form. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  let score = 0;
  if (password.length >= PASSWORD_MIN) score++;
  if (password.length >= 12) score++;
  if (/[a-zā-ž]/.test(password) && /[A-ZĀ-Ž]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
}
