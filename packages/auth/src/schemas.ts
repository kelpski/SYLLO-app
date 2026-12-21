import { z } from "zod";
import { existingPasswordSchema, newPasswordSchema } from "./password";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "auth.errors.emailRequired")
  .max(254, "auth.errors.emailInvalid")
  .pipe(z.email({ message: "auth.errors.emailInvalid" }));

/** Letters (incl. Latvian diacritics), spaces, hyphens and apostrophes. */
const FIRST_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}' \-]*$/u;

export const preferredFirstNameSchema = z
  .string()
  .trim()
  .min(1, "auth.errors.firstNameRequired")
  .max(50, "auth.errors.firstNameTooLong")
  .regex(FIRST_NAME_PATTERN, "auth.errors.firstNameInvalid");

export const signInSchema = z.object({
  email: emailSchema,
  password: existingPasswordSchema,
  next: z.string().max(2048).optional(),
});
export type SignInInput = z.infer<typeof signInSchema>;

/** Coerces form strings ("2010") to a whole number. */
const birthYearField = z.coerce
  .number({ message: "auth.errors.birthYearRequired" })
  .int("auth.errors.birthYearInvalid")
  .min(1900, "auth.errors.birthYearInvalid")
  .max(2100, "auth.errors.birthYearInvalid");

/** Accepts checkbox values ("on", "true", true). */
const requiredConsent = (message: string) =>
  z.preprocess((v) => v === true || v === "on" || v === "true", z.literal(true, { message }));

export const signUpSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  firstName: preferredFirstNameSchema,
  birthYear: birthYearField,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "auth.errors.countryInvalid")
    .default("LV"),
  acceptTerms: requiredConsent("auth.errors.termsRequired"),
  acceptPrivacy: requiredConsent("auth.errors.privacyRequired"),
  locale: z.enum(["en", "lv"]).default("lv"),
  next: z.string().max(2048).optional(),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "auth.errors.passwordMismatch",
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const resendVerificationSchema = z.object({ email: emailSchema });

/** The phrase a user must type to confirm account deletion. Language-neutral on purpose. */
export const ACCOUNT_DELETION_PHRASE = "DELETE";

export const deleteAccountSchema = z.object({
  confirmation: z.literal(ACCOUNT_DELETION_PHRASE, { message: "account.errors.confirmationMismatch" }),
  /** Required when the session is not recent (email/password accounts). */
  password: z.string().min(1).max(256).optional(),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** Flattens zod issues into `{ field: messageKey }` (first issue per field). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_form";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
