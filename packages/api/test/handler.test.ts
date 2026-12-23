import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, createApi, createLogger, json, MemoryRateLimiter, type ResolvedSession } from "../src";

type Client = { tag: string };
const silent = createLogger({ sink: () => {} });

const session: ResolvedSession<Client> = {
  user: { id: "u1", email: "a@b.lv", role: "authenticated", aal: "aal1", sessionId: "s1", isAnonymous: false, claims: {} },
  supabase: { tag: "user-client" },
  accessToken: "tok",
  via: "bearer",
};

function api(opts: { authed?: boolean; limiter?: MemoryRateLimiter; cron?: string } = {}) {
  return createApi<Client>({
    resolveSession: async () => (opts.authed ? session : null),
    logger: silent,
    ...(opts.limiter ? { rateLimiter: opts.limiter } : {}),
    cronSecret: () => opts.cron,
  });
}

async function body(res: Response) {
  return (await res.json()) as Record<string, any>;
}

describe("createHandler", () => {
  it("maps AI provider failures to an honest unavailable error", async () => {
    class AiProviderError extends Error {
      override readonly name = "AiProviderError";
      readonly code = "provider_unavailable";
      readonly retryable = true;
    }
    const h = api().createHandler({ name: "t", auth: "public", handler: () => { throw new AiProviderError("boom"); } });
    const res = await h(new Request("http://x/api"));
    expect(res.status).toBe(503);
    const b = await body(res);
    expect(b.error.code).toBe("unavailable");
    expect(b.error.details.messageKey).toBe("ai.errors.providerUnavailable");
  });

  it("public routes return { data } with a request id", async () => {
    const h = api().createHandler({ name: "t", auth: "public", handler: () => ({ ok: true }) });
    const res = await h(new Request("http://x/api"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await body(res)).toEqual({ data: { ok: true } });
  });

  it("user routes reject anonymous callers", async () => {
    const h = api().createHandler({ name: "t", auth: "user", handler: () => "x" });
    const res = await h(new Request("http://x/api"));
    expect(res.status).toBe(401);
    expect((await body(res)).error.code).toBe("unauthorized");
  });

  it("user routes receive the session", async () => {
    const h = api({ authed: true }).createHandler({
      name: "t",
      auth: "user",
      handler: ({ user, supabase, via }) => ({ id: user.id, client: supabase.tag, via }),
    });
    expect((await body(await h(new Request("http://x/api")))).data).toEqual({ id: "u1", client: "user-client", via: "bearer" });
  });

  it("validates JSON input", async () => {
    const h = api({ authed: true }).createHandler({
      name: "t",
      auth: "user",
      schema: z.object({ n: z.number().int() }),
      handler: ({ input }) => input.n * 2,
    });
    const post = (b: string, type = "application/json") =>
      h(new Request("http://x/api", { method: "POST", body: b, headers: { "content-type": type } }));
    expect((await body(await post('{"n":2}'))).data).toBe(4);
    const bad = await post('{"n":"2"}');
    expect(bad.status).toBe(422);
    expect((await body(bad)).error).toMatchObject({ code: "validation_failed", details: { fields: { n: expect.any(String) } } });
    expect((await body(await post("{nope"))).error.details.reason).toBe("malformed_json");
    expect((await body(await post('{"n":1}', "text/plain"))).error.details.reason).toBe("unsupported_content_type");
  });

  it("validates query input for GET", async () => {
    const h = api().createHandler({
      name: "t",
      auth: "public",
      schema: z.object({ q: z.string().min(2) }),
      handler: ({ input }) => input.q,
    });
    expect((await body(await h(new Request("http://x/api?q=hello")))).data).toBe("hello");
    expect((await h(new Request("http://x/api?q=h"))).status).toBe(422);
  });

  it("rejects oversized bodies", async () => {
    const h = api().createHandler({ name: "t", auth: "public", schema: z.any(), maxBodyBytes: 10, handler: () => 1 });
    const res = await h(new Request("http://x/api", { method: "POST", body: JSON.stringify({ a: "0123456789" }), headers: { "content-type": "application/json" } }));
    expect((await body(res)).error.details.reason).toBe("body_too_large");
  });

  it("maps ApiError and hides unexpected errors", async () => {
    const sink = vi.fn();
    const a = createApi<Client>({ resolveSession: async () => null, logger: createLogger({ sink }) });
    const known = a.createHandler({ name: "t", auth: "public", handler: () => { throw new ApiError("conflict", "Already exists"); } });
    expect(await body(await known(new Request("http://x")))).toMatchObject({ error: { code: "conflict", message: "Already exists" } });
    const boom = a.createHandler({ name: "t", auth: "public", handler: () => { throw new Error("db password is hunter2 for a@b.lv"); } });
    const res = await boom(new Request("http://x"));
    expect(res.status).toBe(500);
    expect((await body(res)).error.message).not.toContain("hunter2");
    const logged = JSON.stringify(sink.mock.calls);
    expect(logged).not.toContain("a@b.lv");
  });

  it("returns custom responses untouched apart from the request id", async () => {
    const h = api().createHandler({ name: "t", auth: "public", handler: () => json({ a: 1 }, { status: 201 }) });
    const res = await h(new Request("http://x"));
    expect(res.status).toBe(201);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("rate limits per user", async () => {
    const limiter = new MemoryRateLimiter();
    const h = api({ authed: true, limiter }).createHandler({ name: "t", auth: "user", rateLimit: { limit: 2, windowMs: 60_000 }, handler: () => 1 });
    expect((await h(new Request("http://x"))).status).toBe(200);
    expect((await h(new Request("http://x"))).status).toBe(200);
    const third = await h(new Request("http://x"));
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBeTruthy();
  });

  it("rate limits public routes per IP", async () => {
    const limiter = new MemoryRateLimiter();
    const h = api({ limiter }).createHandler({ name: "t", auth: "public", rateLimit: { limit: 1, windowMs: 60_000 }, handler: () => 1 });
    const req = (ip: string) => new Request("http://x", { headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } });
    expect((await h(req("1.1.1.1"))).status).toBe(200);
    expect((await h(req("1.1.1.1"))).status).toBe(429);
    expect((await h(req("2.2.2.2"))).status).toBe(200);
  });

  it("cron routes require the secret", async () => {
    const make = (cron?: string) => api(cron ? { cron } : {}).createHandler({ name: "c", auth: "cron", handler: () => "ran" });
    expect((await body(await make()(new Request("http://x")))).error.code).toBe("requires_configuration");
    const h = make("s3cret-value");
    expect((await h(new Request("http://x", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    expect((await h(new Request("http://x", { headers: { authorization: "Bearer s3cret-value" } }))).status).toBe(200);
  });

  it("webhook routes verify the raw body", async () => {
    const h = api().createHandler({
      name: "w",
      auth: "webhook",
      schema: z.object({ type: z.string() }),
      verifyWebhook: (req, raw) => req.headers.get("x-sig") === `sig:${raw.length}`,
      handler: ({ input, rawBody }) => ({ type: input.type, len: rawBody.length }),
    });
    const raw = '{"type":"invoice.paid"}';
    const ok = await h(new Request("http://x", { method: "POST", body: raw, headers: { "x-sig": `sig:${raw.length}` } }));
    expect((await body(ok)).data).toEqual({ type: "invoice.paid", len: raw.length });
    const bad = await h(new Request("http://x", { method: "POST", body: raw, headers: { "x-sig": "nope" } }));
    expect(bad.status).toBe(401);
  });

  it("refuses to build a webhook route without verification", () => {
    expect(() => api().createHandler({ name: "w", auth: "webhook", handler: () => 1 })).toThrow();
  });

  it("propagates requires_configuration from the session resolver", async () => {
    const a = createApi<Client>({
      resolveSession: async () => { throw new ApiError("requires_configuration", "Supabase is not configured."); },
      logger: silent,
    });
    const res = await a.createHandler({ name: "t", auth: "user", handler: () => 1 })(new Request("http://x"));
    expect(res.status).toBe(503);
    expect((await body(res)).error.code).toBe("requires_configuration");
  });

  it("passes route params", async () => {
    const h = api().createHandler({ name: "t", auth: "public", handler: ({ params }) => params.id });
    const res = await h(new Request("http://x"), { params: Promise.resolve({ id: "42" }) });
    expect((await body(res)).data).toBe("42");
  });
});
