import { describe, expect, it } from "vitest";

import { parseAuthCallback } from "../callback";
import { createChunkedStorage, sanitizeKey, type SecureKV } from "../chunkedSecureStore";
import { authErrorKey } from "../errors";
import { parseAuthSettings } from "../providerSettings";
import { passwordStrength, validateBirthYear, validateEmail, validatePassword, validatePreferredName } from "../validation";

function memoryKV(): SecureKV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (k) => data.get(k) ?? null,
    setItemAsync: async (k, v) => {
      if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error(`invalid key ${k}`);
      if (v.length > 2048) throw new Error("value too large");
      data.set(k, v);
    },
    deleteItemAsync: async (k) => {
      data.delete(k);
    },
  };
}

describe("chunked SecureStore adapter", () => {
  it("stores values larger than the SecureStore limit across chunks", async () => {
    const kv = memoryKV();
    const s = createChunkedStorage(kv, 1000);
    const session = JSON.stringify({ access_token: "a".repeat(3500), user: { id: "u" } });
    await s.setItem("sb-syllo-auth-token", session);
    expect(await s.getItem("sb-syllo-auth-token")).toBe(session);
    expect(kv.data.get("sb-syllo-auth-token.n")).toBe("4");
  });

  it("removes stale chunks when the value shrinks and on removeItem", async () => {
    const kv = memoryKV();
    const s = createChunkedStorage(kv, 10);
    await s.setItem("k", "x".repeat(35));
    await s.setItem("k", "short");
    expect([...kv.data.keys()].sort()).toEqual(["k.0", "k.n"]);
    expect(await s.getItem("k")).toBe("short");
    await s.removeItem("k");
    expect(kv.data.size).toBe(0);
    expect(await s.getItem("k")).toBeNull();
  });

  it("treats a missing chunk as signed out instead of returning corrupt JSON", async () => {
    const kv = memoryKV();
    const s = createChunkedStorage(kv, 10);
    await s.setItem("k", "y".repeat(25));
    kv.data.delete("k.1");
    expect(await s.getItem("k")).toBeNull();
  });

  it("sanitises keys SecureStore would reject", () => {
    expect(sanitizeKey("sb:proj/auth token")).toBe("sb_proj_auth_token");
  });
});

describe("validation", () => {
  const now = new Date("2026-12-21T12:00:00Z");
  it("gates age by birth year (13+)", () => {
    expect(validateBirthYear("2013", now)).toBeNull();
    expect(validateBirthYear("2014", now)).toBe("validation.tooYoung");
    expect(validateBirthYear("1900", now)).toBe("validation.birthYearInvalid");
    expect(validateBirthYear("20x0", now)).toBe("validation.birthYearInvalid");
    expect(validateBirthYear(2030, now)).toBe("validation.birthYearInvalid");
  });
  it("validates email, password and name", () => {
    expect(validateEmail("elina@skola.lv")).toBeNull();
    expect(validateEmail("elina@")).toBe("validation.emailInvalid");
    expect(validateEmail(" ")).toBe("validation.emailRequired");
    expect(validatePassword("short1")).toBe("validation.passwordShort");
    expect(validatePassword("onlyletters")).toBe("validation.passwordWeak");
    expect(validatePassword("Mācības2026")).toBeNull();
    expect(validatePreferredName("  ")).toBe("validation.nameRequired");
    expect(passwordStrength("Abcdefgh12!x")).toBe(4);
    expect(passwordStrength("abc")).toBe(0);
  });
});

describe("auth callback parsing", () => {
  it("reads PKCE codes and the reset marker", () => {
    expect(parseAuthCallback("zerrlo://auth/callback?code=abc123&next=reset")).toMatchObject({ code: "abc123", next: "reset" });
  });
  it("reads implicit-flow fragments and errors", () => {
    const p = parseAuthCallback("zerrlo://auth/callback#access_token=at&refresh_token=rt&type=recovery");
    expect(p).toMatchObject({ accessToken: "at", refreshToken: "rt", type: "recovery", code: null });
    const e = parseAuthCallback("zerrlo://auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid");
    expect(e).toMatchObject({ error: "access_denied", errorCode: "otp_expired", errorDescription: "Email link is invalid" });
  });
});

describe("auth errors and provider settings", () => {
  it("maps Supabase errors to friendly keys", () => {
    expect(authErrorKey({ code: "invalid_credentials" })).toBe("authError.invalidCredentials");
    expect(authErrorKey({ message: "Unsupported provider: provider is not enabled" })).toBe("authError.providerDisabled");
    expect(authErrorKey({ code: "over_email_send_rate_limit" })).toBe("authError.rateLimited");
    expect(authErrorKey({ code: "ERR_REQUEST_CANCELED" })).toBe("authError.cancelled");
    expect(authErrorKey({ name: "AuthRetryableFetchError", message: "Network request failed" })).toBe("authError.network");
    expect(authErrorKey({ code: "otp_expired" })).toBe("authError.linkInvalid");
    expect(authErrorKey("??")).toBe("authError.unknown");
  });
  it("reads enabled providers from /auth/v1/settings", () => {
    expect(parseAuthSettings({ external: { google: true, apple: false, email: true }, disable_signup: false })).toEqual({
      email: true,
      google: true,
      apple: false,
      signupDisabled: false,
      known: true,
    });
    expect(parseAuthSettings(null).known).toBe(false);
  });
});
