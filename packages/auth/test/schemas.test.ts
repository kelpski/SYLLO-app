import { describe, expect, it } from "vitest";
import { deleteAccountSchema, fieldErrors, resetPasswordSchema, signInSchema, signUpSchema } from "../src";

const valid = {
  email: "  Anna.Berzina@Example.LV ",
  password: "violet-river-lamp",
  firstName: "Anna-Marija",
  birthYear: "2009",
  acceptTerms: "on",
  acceptPrivacy: "on",
};

describe("signUpSchema", () => {
  it("parses form data and normalises fields", () => {
    const out = signUpSchema.parse(valid);
    expect(out.email).toBe("anna.berzina@example.lv");
    expect(out.birthYear).toBe(2009);
    expect(out.country).toBe("LV");
    expect(out.locale).toBe("lv");
    expect(out.acceptTerms).toBe(true);
  });
  it("accepts Latvian diacritics in names", () => {
    expect(signUpSchema.safeParse({ ...valid, firstName: "Ēriks" }).success).toBe(true);
  });
  it("requires consent and a valid email", () => {
    const result = signUpSchema.safeParse({ ...valid, email: "nope", acceptTerms: undefined });
    expect(result.success).toBe(false);
    const errors = fieldErrors(result.error!);
    expect(errors.email).toBe("auth.errors.emailInvalid");
    expect(errors.acceptTerms).toBe("auth.errors.termsRequired");
  });
  it("rejects names with digits or symbols", () => {
    expect(signUpSchema.safeParse({ ...valid, firstName: "<script>" }).success).toBe(false);
  });
});

describe("other schemas", () => {
  it("signIn requires email and password", () => {
    expect(signInSchema.safeParse({ email: "a@b.lv", password: "x" }).success).toBe(true);
    expect(signInSchema.safeParse({ email: "a@b.lv", password: "" }).success).toBe(false);
  });
  it("reset password must match", () => {
    const r = resetPasswordSchema.safeParse({ password: "violet-river-lamp", confirmPassword: "violet-river-lamb" });
    expect(r.success).toBe(false);
    expect(fieldErrors(r.error!).confirmPassword).toBe("auth.errors.passwordMismatch");
  });
  it("delete account requires the exact phrase", () => {
    expect(deleteAccountSchema.safeParse({ confirmation: "DELETE" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ confirmation: "delete" }).success).toBe(false);
  });
});
