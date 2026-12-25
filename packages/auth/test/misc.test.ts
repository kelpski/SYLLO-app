import { describe, expect, it } from "vitest";
import {
  authErrorKey,
  buildAuthCallbackUrl,
  extractBearerToken,
  isOAuthProvider,
  isProviderDisabledError,
  isRecentlyAuthenticated,
  lastAuthenticatedAt,
  OAUTH_PROVIDER_CONFIG,
} from "../src";

const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";

describe("extractBearerToken", () => {
  it("extracts JWT-shaped tokens", () => {
    expect(extractBearerToken(`Bearer ${jwt}`)).toBe(jwt);
    expect(extractBearerToken(`bearer   ${jwt} `)).toBe(jwt);
  });
  it("rejects other schemes and garbage", () => {
    expect(extractBearerToken(null)).toBeNull();
    expect(extractBearerToken(`Basic ${jwt}`)).toBeNull();
    expect(extractBearerToken("Bearer not-a-jwt")).toBeNull();
    expect(extractBearerToken(`Bearer ${jwt} extra`)).toBeNull();
    expect(extractBearerToken(`Bearer ${"a".repeat(9000)}.b.c`)).toBeNull();
  });
});

describe("oauth helpers", () => {
  it("knows the supported providers", () => {
    expect(isOAuthProvider("google")).toBe(true);
    expect(isOAuthProvider("github")).toBe(false);
    expect(OAUTH_PROVIDER_CONFIG.apple.scopes).toContain("email");
  });
  it("builds a callback URL with a sanitised next", () => {
    expect(buildAuthCallbackUrl("https://app.werloo.example", "/calendar")).toBe(
      "https://app.werloo.example/auth/callback?next=%2Fcalendar",
    );
    expect(buildAuthCallbackUrl("https://app.werloo.example", "https://evil.example")).toBe(
      "https://app.werloo.example/auth/callback?next=%2Foverview",
    );
  });
  it("detects provider-disabled errors", () => {
    expect(isProviderDisabledError({ code: "validation_failed", message: "Unsupported provider: provider is not enabled" })).toBe(true);
    expect(isProviderDisabledError({ code: "provider_disabled" })).toBe(true);
    expect(isProviderDisabledError({ code: "invalid_credentials" })).toBe(false);
    expect(isProviderDisabledError(null)).toBe(false);
  });
});

describe("recency", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const t = now.getTime() / 1000;
  it("reads the latest amr timestamp", () => {
    expect(lastAuthenticatedAt({ amr: [{ method: "password", timestamp: t - 900 }, { method: "otp", timestamp: t - 30 }] })).toBe(t - 30);
    expect(lastAuthenticatedAt({ amr: ["password"] })).toBeNull();
    expect(lastAuthenticatedAt(null)).toBeNull();
  });
  it("checks the max age", () => {
    expect(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: t - 60 }] }, now)).toBe(true);
    expect(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: t - 3600 }] }, now)).toBe(false);
    expect(isRecentlyAuthenticated({ amr: [{ method: "password", timestamp: t + 3600 }] }, now)).toBe(false);
  });
});

describe("authErrorKey", () => {
  it("maps known codes and messages", () => {
    expect(authErrorKey({ code: "invalid_credentials" })).toBe("auth.errors.invalidCredentials");
    expect(authErrorKey({ code: "email_exists" })).toBe("auth.errors.emailTaken");
    expect(authErrorKey({ message: "Invalid login credentials" })).toBe("auth.errors.invalidCredentials");
    expect(authErrorKey({ status: 429 })).toBe("auth.errors.rateLimited");
    expect(authErrorKey({ code: "something_new" })).toBe("auth.errors.unknown");
    expect(authErrorKey(null)).toBe("auth.errors.unknown");
  });
});
