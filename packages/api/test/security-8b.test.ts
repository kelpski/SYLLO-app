import { describe, expect, it } from "vitest";
import {
  createApi,
  createLogger,
  hashRateLimitKey,
  isSameOriginRequest,
  MemoryRateLimiter,
  PostgresRateLimiter,
  type ConsumeRateLimitRpc,
  type ResolvedSession,
} from "../src";

type Client = { tag: string };
const silent = createLogger({ sink: () => {} });
const user = { id: "u1", email: "a@b.lv", role: "authenticated", aal: "aal1", sessionId: "s1", isAnonymous: false, claims: {} };
const cookieSession: ResolvedSession<Client> = { user, supabase: { tag: "c" }, accessToken: "tok", via: "cookie" };
const bearerSession: ResolvedSession<Client> = { ...cookieSession, via: "bearer" };

/** In-memory stand-in for public.consume_rate_limit() with the same semantics (epoch-aligned fixed windows). */
function fakeRpc(now: () => number) {
  const buckets = new Map<string, number>();
  const calls: Array<{ p_key: string; p_limit: number; p_window_seconds: number }> = [];
  const rpc: ConsumeRateLimitRpc = async (args) => {
    calls.push(args);
    if (!/^[0-9a-f]{64}$/.test(args.p_key)) return { data: null, error: { message: "rate limit key must be a SHA-256 hex digest", code: "22023" } };
    const start = Math.floor(now() / 1000 / args.p_window_seconds) * args.p_window_seconds;
    const id = `${args.p_key}:${args.p_window_seconds}:${start}`;
    const count = (buckets.get(id) ?? 0) + 1;
    buckets.set(id, count);
    return { data: [{ allowed: count <= args.p_limit, remaining: Math.max(0, args.p_limit - count), reset_at: new Date((start + args.p_window_seconds) * 1000).toISOString(), current_count: count }], error: null };
  };
  return { rpc, calls, buckets };
}

describe("PostgresRateLimiter", () => {
  it("counts through the shared store and refuses over the limit", async () => {
    let t = Date.UTC(2026, 11, 24, 10, 0, 5);
    const { rpc, calls } = fakeRpc(() => t);
    const limiter = new PostgresRateLimiter({ rpc, secret: "server-secret", now: () => t });
    const rule = { limit: 2, windowMs: 60_000 };
    expect((await limiter.consume("ai.chat:user:u1", rule)).allowed).toBe(true);
    const second = await limiter.consume("ai.chat:user:u1", rule);
    expect(second).toMatchObject({ allowed: true, remaining: 0, limit: 2 });
    expect((await limiter.consume("ai.chat:user:u1", rule)).allowed).toBe(false);
    expect(second.resetAt).toBe(Date.UTC(2026, 11, 24, 10, 1, 0));
    // the next window starts fresh
    t += 60_000;
    expect((await limiter.consume("ai.chat:user:u1", rule)).allowed).toBe(true);
    expect(calls[0]).toMatchObject({ p_limit: 2, p_window_seconds: 60 });
  });

  it("two instances share one window (the point of a shared store)", async () => {
    const t = Date.UTC(2026, 11, 24, 10, 0, 5);
    const { rpc } = fakeRpc(() => t);
    const a = new PostgresRateLimiter({ rpc, secret: "s" });
    const b = new PostgresRateLimiter({ rpc, secret: "s" });
    const rule = { limit: 3, windowMs: 60_000 };
    await a.consume("k", rule);
    await b.consume("k", rule);
    await a.consume("k", rule);
    expect((await b.consume("k", rule)).allowed).toBe(false);
  });

  it("never sends raw IPs, emails or user ids: only 64-char HMAC digests", async () => {
    const { rpc, calls } = fakeRpc(() => 0);
    const limiter = new PostgresRateLimiter({ rpc, secret: "s3cret" });
    const raw = ["action:sign-in:ip:203.0.113.7", "action:sign-in:id:anna@example.lv", "me:user:11111111-1111-4111-8111-111111111111"];
    for (const k of raw) await limiter.consume(k, { limit: 5, windowMs: 1000 });
    for (const c of calls) {
      expect(c.p_key).toMatch(/^[0-9a-f]{64}$/);
      for (const k of raw) for (const part of k.split(":")) if (part.length > 3) expect(c.p_key).not.toContain(part);
    }
    expect(calls[0]!.p_key).toBe(await hashRateLimitKey(raw[0]!, "s3cret"));
    // the secret matters: an attacker without it cannot precompute digests of IPv4 addresses
    expect(await hashRateLimitKey(raw[0]!, "other")).not.toBe(calls[0]!.p_key);
    expect(await hashRateLimitKey(raw[0]!, null)).not.toBe(calls[0]!.p_key);
  });

  it("clamps windows to whole seconds within the database bounds", async () => {
    const { rpc, calls } = fakeRpc(() => 0);
    const limiter = new PostgresRateLimiter({ rpc });
    await limiter.consume("k", { limit: 1, windowMs: 250 });
    await limiter.consume("k", { limit: 1, windowMs: 30 * 86_400_000 });
    expect(calls.map((c) => c.p_window_seconds)).toEqual([1, 604_800]);
  });

  it("falls back to the in-memory limiter when the database fails, and reports it", async () => {
    const errors: unknown[] = [];
    const fallback = new MemoryRateLimiter();
    const limiter = new PostgresRateLimiter({
      rpc: async () => ({ data: null, error: { message: "connection refused", code: "PGRST000" } }),
      fallback,
      onError: (e) => errors.push(e),
    });
    const rule = { limit: 1, windowMs: 60_000 };
    expect((await limiter.consume("k", rule)).allowed).toBe(true);
    expect((await limiter.consume("k", rule)).allowed).toBe(false);
    expect(errors).toEqual([{ message: "connection refused", code: "PGRST000" }, { message: "connection refused", code: "PGRST000" }]);
    // a thrown error (network) also falls back
    const throwing = new PostgresRateLimiter({ rpc: () => Promise.reject(new Error("fetch failed")), onError: (e) => errors.push(e) });
    expect((await throwing.consume("k", rule)).allowed).toBe(true);
    expect(errors.at(-1)).toEqual({ message: "fetch failed" });
  });
});

describe("CSRF origin check", () => {
  const post = (headers: Record<string, string>) => new Request("https://app.werloo.example/api/v1/account/sign-out-all", { method: "POST", headers });

  it("decides by Origin, then Sec-Fetch-Site", () => {
    expect(isSameOriginRequest(post({ origin: "https://app.werloo.example" }))).toBe(true);
    expect(isSameOriginRequest(post({ origin: "https://werloo.example" }))).toBe(false); // same site, other origin
    expect(isSameOriginRequest(post({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOriginRequest(post({ origin: "null" }))).toBe(false);
    expect(isSameOriginRequest(post({ origin: "https://app.werloo.example" }), ["https://app.werloo.example"])).toBe(true);
    expect(isSameOriginRequest(new Request("http://10.0.0.1/x", { method: "POST", headers: { origin: "https://app.werloo.example" } }), ["https://app.werloo.example/"])).toBe(true);
    expect(isSameOriginRequest(post({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOriginRequest(post({ "sec-fetch-site": "same-site" }))).toBe(false);
    expect(isSameOriginRequest(post({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOriginRequest(post({}))).toBe(true); // non-browser client
  });

  it("refuses cross-site cookie POSTs before the handler runs; bearer and GET are unaffected", async () => {
    let ran = 0;
    const make = (s: ResolvedSession<Client>) =>
      createApi<Client>({ resolveSession: async () => s, logger: silent }).createHandler({ name: "t", auth: "user", input: "none", handler: () => ++ran });
    const evil = { origin: "https://evil.example" };
    const res = await make(cookieSession)(post(evil));
    expect(res.status).toBe(403);
    expect(((await res.json()) as any).error.details.reason).toBe("cross_site");
    expect(ran).toBe(0);
    expect((await make(bearerSession)(post(evil))).status).toBe(200);
    expect((await make(cookieSession)(new Request("https://app.werloo.example/x", { headers: evil }))).status).toBe(200);
    expect((await make(cookieSession)(post({ origin: "https://app.werloo.example" }))).status).toBe(200);
    expect(ran).toBe(3);
  });
});

describe("default rate limit", () => {
  it("applies to unsafe user routes without their own rule, not to GETs", async () => {
    const api = createApi<Client>({ resolveSession: async () => bearerSession, logger: silent, rateLimiter: new MemoryRateLimiter(), defaultRateLimit: { limit: 2, windowMs: 60_000 } });
    const h = api.createHandler({ name: "t.default", auth: "user", input: "none", handler: () => "ok" });
    const req = (method: string) => new Request("http://x/api", { method });
    expect((await h(req("POST"))).status).toBe(200);
    expect((await h(req("POST"))).headers.get("ratelimit-remaining")).toBe("0");
    const limited = await h(req("POST"));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    for (let i = 0; i < 5; i++) expect((await h(req("GET"))).status).toBe(200);
  });
});

describe("logger → error reporter", () => {
  it("forwards error logs with redacted fields and a scrubbed Error", () => {
    const reports: Array<{ message: string; fields: Record<string, unknown>; error: Error | null }> = [];
    const logger = createLogger({ sink: () => {}, reporter: (r) => reports.push(r) }).child({ requestId: "r1", route: "ai.chat" });
    const err = new Error("insert failed for anna@example.lv with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc");
    logger.info("fine", { status: 200 });
    logger.warn("meh");
    logger.error("unhandled error", { error: err, userId: "u1", prompt: "Explain my homework about …", email: "anna@example.lv" });
    expect(reports).toHaveLength(1);
    const r = reports[0]!;
    expect(r.message).toBe("unhandled error");
    expect(r.fields).toMatchObject({ requestId: "r1", route: "ai.chat", prompt: "[redacted]", email: "[redacted]" });
    expect(r.error).toBeInstanceOf(Error);
    expect(r.error!.message).not.toContain("anna@example.lv");
    expect(r.error!.message).not.toContain("eyJ");
    expect(r.error!.stack).not.toContain("anna@example.lv");
    expect(r.error).not.toBe(err);
  });

  it("a failing reporter never breaks logging", () => {
    const lines: unknown[] = [];
    const logger = createLogger({ sink: (_l, rec) => lines.push(rec), reporter: () => { throw new Error("sentry down"); } });
    expect(() => logger.error("x")).not.toThrow();
    expect(lines).toHaveLength(1);
  });
});
