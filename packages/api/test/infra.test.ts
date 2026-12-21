import { describe, expect, it } from "vitest";
import { clientIp, createLogger, getRequestId, MemoryRateLimiter, redact, redactString, timingSafeEqualString } from "../src";

describe("MemoryRateLimiter", () => {
  it("resets after the window", () => {
    let now = 0;
    const l = new MemoryRateLimiter({ now: () => now });
    const rule = { limit: 1, windowMs: 1000 };
    expect(l.consumeSync("k", rule).allowed).toBe(true);
    expect(l.consumeSync("k", rule).allowed).toBe(false);
    now = 1001;
    expect(l.consumeSync("k", rule).allowed).toBe(true);
  });
  it("bounds memory", () => {
    const l = new MemoryRateLimiter({ maxKeys: 10 });
    for (let i = 0; i < 100; i++) l.consumeSync(`k${i}`, { limit: 1, windowMs: 60_000 });
    expect(l.size).toBeLessThanOrEqual(10);
  });
});

describe("redaction", () => {
  it("removes sensitive keys and patterns", () => {
    const out = redact({
      userId: "u1",
      email: "a@b.lv",
      nested: { access_token: "x", note: "contact me at anna@skola.lv" },
      header: "Bearer eyJhbGciOi.eyJzdWIiOi.abc",
      list: [{ password: "p" }],
      error: new Error("failed for eyJhbGciOiJIUzI1.eyJzdWIiOiIxIn0.sig"),
    }) as any;
    expect(out.userId).toBe("u1");
    expect(out.email).toBe("[redacted]");
    expect(out.nested.access_token).toBe("[redacted]");
    expect(out.nested.note).toBe("contact me at [email]");
    expect(out.header).not.toContain("eyJ");
    expect(out.list[0].password).toBe("[redacted]");
    expect(out.error.message).not.toContain("eyJ");
  });
  it("redacts Stripe-style secrets", () => {
    expect(redactString("key sk_live_abcdefghijkl")).toBe("key [redacted]");
  });
  it("logger applies redaction", () => {
    const lines: unknown[] = [];
    const log = createLogger({ sink: (_l, r) => lines.push(r) }).child({ requestId: "r1" });
    log.info("signed in a@b.lv", { token: "t", route: "x" });
    expect(JSON.stringify(lines)).not.toContain("a@b.lv");
    expect(lines[0]).toMatchObject({ requestId: "r1", route: "x", token: "[redacted]" });
  });
});

describe("misc", () => {
  it("request ids", () => {
    const h = (v: Record<string, string>) => new Headers(v);
    expect(getRequestId(h({ "x-request-id": "abcdefgh-1234" }))).toBe("abcdefgh-1234");
    expect(getRequestId(h({ "x-request-id": "<script>" }))).not.toBe("<script>");
  });
  it("client ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 1.1.1.1" }))).toBe("9.9.9.9");
    expect(clientIp(new Headers())).toBe("unknown");
  });
  it("timing safe compare", async () => {
    expect(await timingSafeEqualString("abc", "abc")).toBe(true);
    expect(await timingSafeEqualString("abc", "abd")).toBe(false);
    expect(await timingSafeEqualString("", "")).toBe(false);
  });
});
