import { describe, expect, it } from "vitest";
import { buildCsp, createNonce } from "./csp";
import { staticSecurityHeaders } from "./headers";

describe("buildCsp", () => {
  it("locks scripts to the nonce and forbids framing", () => {
    const csp = buildCsp({ nonce: "abc", supabaseUrl: "https://xyz.supabase.co" });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://xyz.supabase.co wss://xyz.supabase.co https://api.stripe.com");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("allows eval and local websockets only in development", () => {
    const csp = buildCsp({ nonce: "n", supabaseUrl: "http://127.0.0.1:54321", isDev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("ws://127.0.0.1:54321");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
  it("tolerates a missing or invalid Supabase URL", () => {
    expect(buildCsp({ nonce: "n", supabaseUrl: "not a url" })).toContain("connect-src 'self' https://api.stripe.com");
  });
  it("adds the Sentry ingest origin (never the DSN key) only when monitoring is configured", () => {
    const csp = buildCsp({ nonce: "n", supabaseUrl: "https://xyz.supabase.co", sentryDsn: "https://publickey123@o4501.ingest.de.sentry.io/4502" });
    expect(csp).toContain("https://api.stripe.com https://o4501.ingest.de.sentry.io;");
    expect(csp).not.toContain("publickey123");
    expect(buildCsp({ nonce: "n", sentryDsn: "http://k@insecure.example/1" })).not.toContain("insecure.example");
    expect(buildCsp({ nonce: "n", sentryDsn: "" })).not.toContain("sentry");
  });
  it("creates unique nonces", () => {
    expect(createNonce()).not.toBe(createNonce());
    expect(createNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});

describe("staticSecurityHeaders", () => {
  it("adds HSTS only in production", () => {
    expect(staticSecurityHeaders(true).some((h) => h.key === "Strict-Transport-Security")).toBe(true);
    expect(staticSecurityHeaders(false).some((h) => h.key === "Strict-Transport-Security")).toBe(false);
    expect(staticSecurityHeaders(false).find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
  });
});
