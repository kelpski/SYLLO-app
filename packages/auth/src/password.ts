import { z } from "zod";

/**
 * Password policy shared by every Werloo client.
 *
 * - At least 10 characters (NIST SP 800-63B recommends length over composition rules).
 * - At most 72 characters: Supabase Auth hashes with bcrypt, which only uses 72 bytes.
 * - Not one repeated character ("aaaaaaaaaa").
 * - Not in a small list of very common passwords (exact match, case-insensitive).
 *
 * Messages are i18n keys so each client can translate them.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 72;

/** A deliberately small deny-list of the most common passwords of length >= 10. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  "1234567890",
  "0123456789",
  "0987654321",
  "12345678910",
  "123456789a",
  "1q2w3e4r5t",
  "1qaz2wsx3edc",
  "qwertyuiop",
  "qwerty1234",
  "qwerty12345",
  "qwerty123456",
  "asdfghjkl1",
  "zxcvbnm123",
  "password12",
  "password123",
  "password1234",
  "passw0rd123",
  "iloveyou12",
  "iloveyou123",
  "football123",
  "baseball123",
  "princess123",
  "sunshine123",
  "starwars123",
  "whatever123",
  "welcome123",
  "letmein123",
  "trustno1234",
  "superman123",
  "dragon1234",
  "monkey1234",
  "minecraft1",
  "minecraft123",
  "fortnite123",
  "roblox1234",
  "skola12345",
  "parole1234",
  "parole12345",
  "parole123456",
  "latvija123",
  "latvija1234",
  "riga123456",
  "eklase1234",
  "eklase12345",
  "syllo12345",
  "zerrlo12345",
  "werloo12345",
  "werloo123456",
  "zerrlo123456",
  "syllo123456",
  "abcdefghij",
  "abcd123456",
  "abc1234567",
  "a1b2c3d4e5",
  "qazwsxedcrfv",
  "1111111111a",
  "aa12345678",
  "computer123",
  "michael123",
  "jessica123",
  "charlie123",
  "liverpool1",
  "chelsea123",
  "samsung123",
  "google1234",
]);

export type PasswordIssue = "too_short" | "too_long" | "repeated_character" | "common_password";

export function isRepeatedCharacter(password: string): boolean {
  const chars = Array.from(password);
  return chars.length > 0 && chars.every((c) => c === chars[0]);
}

export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.trim().toLowerCase());
}

/** Returns every policy violation (empty array = acceptable). */
export function checkPassword(password: string): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH) issues.push("too_short");
  if (length > PASSWORD_MAX_LENGTH) issues.push("too_long");
  if (isRepeatedCharacter(password)) issues.push("repeated_character");
  if (isCommonPassword(password)) issues.push("common_password");
  return issues;
}

export const PASSWORD_ISSUE_MESSAGE: Record<PasswordIssue, string> = {
  too_short: "auth.errors.passwordTooShort",
  too_long: "auth.errors.passwordTooLong",
  repeated_character: "auth.errors.passwordRepeated",
  common_password: "auth.errors.passwordCommon",
};

/** Zod schema for a *new* password (sign-up, reset, change). */
export const newPasswordSchema = z.string().superRefine((value, ctx) => {
  for (const issue of checkPassword(value)) {
    ctx.addIssue({ code: "custom", message: PASSWORD_ISSUE_MESSAGE[issue], params: { issue } });
  }
});

/** Schema for an *existing* password at sign-in: never leak the policy, only require presence. */
export const existingPasswordSchema = z
  .string()
  .min(1, "auth.errors.passwordRequired")
  .max(256, "auth.errors.passwordTooLong");
