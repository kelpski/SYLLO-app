import { describe, expect, it } from "vitest";
import { checkPassword, newPasswordSchema, existingPasswordSchema, PASSWORD_MAX_LENGTH } from "../src";

describe("checkPassword", () => {
  it("accepts a reasonable passphrase", () => {
    expect(checkPassword("violet-river-lamp")).toEqual([]);
  });
  it("rejects short passwords", () => {
    expect(checkPassword("abc12345")).toContain("too_short");
  });
  it("counts characters, not UTF-16 units", () => {
    expect(checkPassword("ŗūķīšāēļņč")).toEqual([]);
  });
  it("rejects over-long passwords (bcrypt limit)", () => {
    expect(checkPassword("x".repeat(PASSWORD_MAX_LENGTH) + "yz")).toContain("too_long");
  });
  it("rejects a single repeated character", () => {
    expect(checkPassword("aaaaaaaaaaaa")).toContain("repeated_character");
  });
  it("rejects common passwords case-insensitively", () => {
    expect(checkPassword("Password123")).toContain("common_password");
    expect(checkPassword("QWERTYUIOP")).toContain("common_password");
  });
});

describe("password schemas", () => {
  it("newPasswordSchema surfaces i18n keys", () => {
    const result = newPasswordSchema.safeParse("short");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("auth.errors.passwordTooShort");
  });
  it("existingPasswordSchema only requires presence", () => {
    expect(existingPasswordSchema.safeParse("short").success).toBe(true);
    expect(existingPasswordSchema.safeParse("").success).toBe(false);
  });
});
