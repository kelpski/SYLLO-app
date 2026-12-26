import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pseudonymize, scrubBreadcrumb, scrubEvent, scrubText, scrubUrl } from "../scrub";
import { sha256Hex } from "@syllo/utils";

const USER = "11111111-1111-4111-8111-111111111111";
const TASK = "7c0e8f52-3b0a-4c39-9a7e-2f1d3c4b5a69";
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMTExIiwicm9sZSI6ImF1dGhlbnRpY2F0ZWQifQ.c2lnbmF0dXJlLXZhbHVl";

/** A server error event as @sentry/nextjs builds it for a failing route handler (shape from captureRequestError). */
function serverEvent() {
  return {
    event_id: "0f1e2d3c4b5a69788796a5b4c3d2e1f0",
    level: "error",
    platform: "node",
    server_name: "ip-10-0-12-34.eu-central-1.compute.internal",
    transaction: `POST /api/v1/tasks/${TASK}/ai`,
    user: { id: USER, email: "anna.berzina@example.lv", ip_address: "203.0.113.7", username: "anna" },
    request: {
      method: "POST",
      url: `https://app.syllo.example/api/v1/tasks/${TASK}/ai?token=abc123&next=/overview#frag`,
      query_string: "token=abc123&next=/overview",
      cookies: { "sb-abcd-auth-token": "base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0" },
      headers: {
        authorization: `Bearer ${JWT}`,
        cookie: "sb-abcd-auth-token=base64-xyz; syllo-onboarded=" + USER,
        "x-forwarded-for": "203.0.113.7",
        "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        "x-request-id": "req_7f3a",
        "content-type": "application/json",
      },
      data: JSON.stringify({ action: "explain", question: "Kā atrisināt 4.–12. uzdevumu? Mana adrese ir Brīvības iela 1" }),
      env: { REMOTE_ADDR: "203.0.113.7" },
    },
    exception: {
      values: [
        {
          type: "PostgrestError",
          value:
            'duplicate key value violates unique constraint "tasks_user_idempotency_key". Key (user_id, idempotency_key)=(' +
            USER +
            ', Eseja: "Mana pilsēta") already exists. Failing row contains (Eseja: Mana pilsēta, anna.berzina@example.lv).',
          stacktrace: {
            frames: [
              { filename: "/var/task/apps/web/.next/server/chunks/ssr/route.js", function: "POST", lineno: 1, vars: { body: { title: "Eseja: Mana pilsēta" }, accessToken: JWT } },
              { filename: "app:///_next/static/chunks/main.js?v=123", function: "handler", lineno: 2 },
            ],
          },
        },
      ],
    },
    extra: {
      requestId: "req_7f3a",
      route: "tasks.ai",
      userId: USER,
      prompt: "You are Werloo… Student: explain photosynthesis",
      title: "Bioloģija: šūnas uzbūve",
      original_instructions: "Izlasīt 87. lpp.",
      documentText: "Chapter 3: …",
      nested: { output: { content: "AI answer text" }, email: "x@y.lv", count: 3 },
      note: `see https://abc.supabase.co/storage/v1/object/sign/imports/${USER}/a.png?token=${JWT}`,
    },
    tags: { route: "tasks.ai", "user.email": "anna.berzina@example.lv", runtime: "nodejs" },
    contexts: {
      runtime: { name: "node", version: "v22.23.5" },
      os: { name: "Linux" },
      trace: { trace_id: "abc", span_id: "def" },
      state: { tasks: [{ title: "Secret homework" }] },
      response: { status_code: 500 },
    },
    breadcrumbs: [
      { category: "console", message: `ai prompt: ${"Explain my essay"}`, level: "log" },
      { category: "fetch", type: "http", data: { method: "GET", url: `https://abc.supabase.co/rest/v1/tasks?select=*&title=eq.Secret&user_id=eq.${USER}`, status_code: 200, request_body: "{}" } },
      { category: "navigation", data: { from: "/sign-in?next=%2Fassignments%2F" + TASK, to: `/assignments/${TASK}?tab=notes` } },
      { category: "ui.input", message: "input[name=title]" },
      { category: "ui.click", message: 'div.task-row > button.icon-btn[aria-label="Delete Secret homework"]' },
    ],
    modules: { react: "19.3.0" },
  };
}

function dump(value: unknown): string {
  return JSON.stringify(value);
}

describe("sha256Hex / pseudonymize", () => {
  it("matches node:crypto", () => {
    for (const s of ["", "abc", "ā ē ī ū 🚀", "x".repeat(200)]) expect(sha256Hex(s)).toBe(createHash("sha256").update(s).digest("hex"));
  });

  it("is stable, case-insensitive and not the raw id", () => {
    expect(pseudonymize(USER)).toBe(pseudonymize(USER.toUpperCase()));
    expect(pseudonymize(USER)).toMatch(/^u_[0-9a-f]{16}$/);
    expect(pseudonymize(USER)).not.toContain("1111");
  });
});

describe("scrubEvent (server error)", () => {
  const out = scrubEvent(serverEvent())!;
  const text = dump(out);

  it("removes identity: email, IP, username; hashes the user id", () => {
    expect(out.user).toEqual({ id: pseudonymize(USER) });
    expect(text).not.toContain("anna.berzina@example.lv");
    expect(text).not.toContain("203.0.113.7");
    expect(text).not.toContain(USER);
  });

  it("drops request body, cookies, query string, env and auth headers", () => {
    expect(out.request).toEqual({
      method: "POST",
      url: `https://app.syllo.example/api/v1/tasks/${pseudonymize(TASK)}/ai`,
      headers: { "x-request-id": "req_7f3a", "content-type": "application/json" },
    });
    for (const secret of ["abc123", "Brīvības", "Kā atrisināt", "sb-abcd-auth-token", JWT.slice(0, 20), "iPhone"]) expect(text).not.toContain(secret);
  });

  it("scrubs Postgres value echoes from the exception message but keeps the useful part", () => {
    const value = out.exception.values[0]!.value;
    expect(value).toContain('duplicate key value violates unique constraint "tasks_user_idempotency_key"');
    expect(value).toContain("Key (user_id, idempotency_key)=([redacted])");
    expect(value).toContain("Failing row contains ([redacted])");
    expect(value).not.toContain("Mana pilsēta");
  });

  it("drops stack frame locals and query strings in file names", () => {
    const frames = out.exception.values[0]!.stacktrace.frames;
    expect(frames[0]).not.toHaveProperty("vars");
    expect(frames[1]!.filename).toBe("app:///_next/static/chunks/main.js");
  });

  it("redacts AI prompts/outputs, task titles, instructions and document text in extra", () => {
    expect(out.extra).toMatchObject({
      requestId: "req_7f3a",
      route: "tasks.ai",
      userId: pseudonymize(USER),
      prompt: "[redacted]",
      title: "[redacted]",
      original_instructions: "[redacted]",
      documentText: "[redacted]",
      nested: { output: { content: "[redacted]" }, email: "[redacted]", count: 3 },
    });
    expect(String((out.extra as Record<string, unknown>).note)).toBe("see https://abc.supabase.co/storage/v1/object/sign/imports/" + pseudonymize(USER) + "/a.png?[redacted]");
    for (const s of ["photosynthesis", "Bioloģija", "87. lpp", "AI answer text", "Chapter 3"]) expect(text).not.toContain(s);
  });

  it("keeps only environment contexts and safe tags", () => {
    expect(Object.keys(out.contexts).sort()).toEqual(["os", "runtime", "trace"]);
    expect(out.tags).toEqual({ route: "tasks.ai", runtime: "nodejs" });
    expect(text).not.toContain("Secret homework");
    expect(out).not.toHaveProperty("modules");
    expect(out).not.toHaveProperty("server_name");
  });

  it("filters breadcrumbs: no console/input, no query strings, no request bodies", () => {
    expect(out.breadcrumbs.map((b: { category?: string }) => b.category)).toEqual(["fetch", "navigation", "ui.click"]);
    expect(out.breadcrumbs[0]).toMatchObject({ data: { method: "GET", url: "https://abc.supabase.co/rest/v1/tasks", status_code: 200 } });
    expect(out.breadcrumbs[0]!.data).not.toHaveProperty("request_body");
    expect(out.breadcrumbs[1]!.data).toEqual({ from: "/sign-in", to: `/assignments/${pseudonymize(TASK)}` });
    expect(out.breadcrumbs[2]!.message).toBe("div.task-row > button.icon-btn[aria-label]");
    expect(text).not.toContain("Explain my essay");
    expect(text).not.toContain("eq.Secret");
  });

  it("pseudonymises the transaction name", () => {
    expect(out.transaction).toBe(`POST /api/v1/tasks/${pseudonymize(TASK)}/ai`);
  });

  it("does not mutate the input", () => {
    const e = serverEvent();
    scrubEvent(e);
    expect(e.user.email).toBe("anna.berzina@example.lv");
  });
});

describe("scrubEvent (browser error and transaction)", () => {
  it("handles a client-side exception with a logentry", () => {
    const out = scrubEvent({
      platform: "javascript",
      logentry: { message: "Failed to save %s", params: ["Eseja: Mana pilsēta"] },
      message: `Could not load /study-materials/${TASK}?q=secret+search`,
      request: { url: `https://app.syllo.example/assistant?conversation=${TASK}`, headers: { Referer: "https://app.syllo.example/sign-in?next=/x", "User-Agent": "Chrome" } },
      exception: { values: [{ type: "TypeError", value: `Cannot read properties of undefined (reading 'title') at https://app.syllo.example/assistant?draft=Hello%20world` }] },
    })!;
    expect(out.logentry).toEqual({ message: "Failed to save %s" });
    expect(out.message).toBe(`Could not load /study-materials/${pseudonymize(TASK)}?[redacted]`);
    expect(out.request).toEqual({ url: "https://app.syllo.example/assistant" });
    expect(out.exception.values[0]!.value).toContain("https://app.syllo.example/assistant?[redacted]");
    expect(dump(out)).not.toContain("Hello%20world");
  });

  it("scrubs transaction spans (db statements, URLs with tokens)", () => {
    const out = scrubEvent({
      type: "transaction",
      transaction: `/assignments/${TASK}`,
      spans: [
        { op: "http.client", description: `GET https://abc.supabase.co/storage/v1/object/sign/documents/${USER}/x.pdf?token=${JWT}`, data: { "http.query": "?token=x", url: "https://abc.supabase.co/x?token=y", "http.response.status_code": 200 } },
        { op: "db", description: "select * from tasks where title = 'Secret'", data: { "db.statement": "select * from tasks where title = 'Secret'" } },
      ],
    })!;
    const text = dump(out);
    expect(out.transaction).toBe(`/assignments/${pseudonymize(TASK)}`);
    expect(out.spans[0]!.data).toEqual({ url: "https://abc.supabase.co/x", "http.response.status_code": 200 });
    expect(out.spans[1]!.data).toEqual({});
    expect(text).not.toContain(JWT.slice(0, 20));
    expect(text).not.toContain(USER);
  });

  it("drops the event instead of sending it unscrubbed when it cannot be processed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    cyclic.toJSON = () => {
      throw new Error("nope");
    };
    // structuredClone fails on functions, JSON fallback throws → null
    expect(scrubEvent(cyclic)).toBeNull();
  });
});

describe("helpers", () => {
  it("scrubText covers tokens, Stripe keys, emails and long input", () => {
    const s = scrubText(`token ${JWT} key sk_live_abcdefghij1234 mail a.b@c.lv ` + "x".repeat(5000));
    expect(s).not.toContain("eyJ");
    expect(s).not.toContain("sk_live_");
    expect(s).not.toContain("a.b@c.lv");
    expect(s.length).toBeLessThanOrEqual(1001);
  });

  it("scrubUrl strips query and fragment from relative and absolute URLs", () => {
    expect(scrubUrl("/auth/callback?code=xyz&next=/overview")).toBe("/auth/callback");
    expect(scrubUrl("https://app.syllo.example/x#access_token=abc")).toBe("https://app.syllo.example/x");
  });

  it("scrubBreadcrumb keeps sentry/ui.click crumbs but redacts their data", () => {
    expect(scrubBreadcrumb({ category: "console", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.keypress" })).toBeNull();
    const c = scrubBreadcrumb({ category: "custom", message: "saved", data: { title: "Secret", count: 2, userId: USER } })!;
    expect(c.data).toEqual({ title: "[redacted]", count: 2, userId: pseudonymize(USER) });
  });
});

describe("mobile breadcrumbs", () => {
  it("drops labels from touch breadcrumbs", () => {
    const b = scrubBreadcrumb({ category: "touch", message: "Touch event within element: Eseja par Raini", data: { path: [{ label: "Eseja par Raini" }] } });
    expect(b).toEqual({ category: "touch", message: undefined, data: undefined });
  });
  it("strips route params from navigation breadcrumbs", () => {
    const b = scrubBreadcrumb({ category: "navigation", data: { from: `/tasks/${TASK}?prompt=hello`, to: "/focus?taskId=x" } });
    expect(JSON.stringify(b)).not.toContain("hello");
    expect(JSON.stringify(b)).not.toContain(TASK);
  });
});
