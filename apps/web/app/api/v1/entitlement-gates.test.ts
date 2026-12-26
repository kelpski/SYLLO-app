/**
 * Pro endpoints enforce entitlements on the server (never only in the UI). Route modules run with
 * a fake Supabase client standing in for the signed-in student.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "../../../../../packages/api/test/fake-supabase";

vi.mock("server-only", () => ({}));

const U = "aaaaaaaa-0000-4000-8000-000000000001";
const state: { fake: FakeDb } = { fake: new FakeDb() };

vi.mock("@/lib/api/server", async () => {
  const { createApi, createLogger } = await import("@syllo/api");
  const api = createApi({
    logger: createLogger({ sink: () => {} }),
    resolveSession: async () => ({
      user: { id: U, email: "anna@example.lv", role: "authenticated", aal: "aal1", sessionId: "s", isAnonymous: false, claims: {} },
      supabase: state.fake.client(U),
      accessToken: "t",
      via: "bearer" as const,
    }),
  });
  return { createHandler: api.createHandler, logger: createLogger({ sink: () => {} }) };
});

const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function grantPro(fake: FakeDb) {
  fake.table("subscription_entitlements").push(
    ...["pro", "practice_tests", "documents.analysis", "exam_prep.personalised", "analytics.advanced", "scheduling.advanced", "workload.advanced", "durations.personalised"].map((entitlement) => ({
      id: `e-${entitlement}`,
      user_id: U,
      entitlement,
      source: "stripe",
      is_active: true,
      starts_at: "2026-01-01T00:00:00Z",
      expires_at: "2099-01-01T00:00:00Z",
    })),
  );
}

async function code(res: Response) {
  const json = (await res.json()) as { error?: { code: string; details?: { entitlement?: string } } };
  return { status: res.status, code: json.error?.code ?? null, entitlement: json.error?.details?.entitlement ?? null };
}

const QUIZ = { topic: "Šūnas uzbūve", questionCount: 5 };

// The first test in this file cold-loads the route modules, which can exceed 5 s on a busy machine.
describe("Pro gates on API routes", { timeout: 30_000 }, () => {
  beforeEach(() => {
    state.fake = new FakeDb({ profiles: [{ user_id: U, timezone: "Europe/Riga", locale: "lv" }] });
  });

  // Study help is open to Free within its weekly allowance (enforced by the usage limit, not an
  // entitlement), so a free student is never refused by plan alone.
  it("practice-test generation is open to Free (weekly allowance, no entitlement gate)", async () => {
    const { POST } = await import("./study/quizzes/generate/route");
    const free = await code(await POST(post(QUIZ)));
    expect(free.entitlement ?? null).toBeNull();
  });

  it("AI flashcard generation is open to Free; cards from a document stay Premium", async () => {
    const { POST } = await import("./study/flashcards/generate/route");
    expect((await code(await POST(post({ topic: "Šūnas", count: 10 })))).entitlement ?? null).toBeNull();
    expect(await code(await POST(post({ documentId: "aaaaaaaa-0000-4000-8000-0000000000d1", count: 10 })))).toMatchObject({
      code: "subscription_required",
      entitlement: "documents.analysis",
    });
    grantPro(state.fake);
    expect((await code(await POST(post({ documentId: "aaaaaaaa-0000-4000-8000-0000000000d1", count: 10 })))).code).not.toBe("subscription_required");
  });

  it("revision plans are open to Free (weekly allowance)", async () => {
    const { POST } = await import("./study/plans/generate/route");
    expect((await code(await POST(post({ assessmentId: "aaaaaaaa-0000-4000-8000-0000000000a1" })))).entitlement ?? null).toBeNull();
  });

  it("document Q&A needs documents.analysis", async () => {
    const { POST } = await import("./documents/ask/route");
    const body = { question: "Kas ir mitohondrijs?", documentIds: ["aaaaaaaa-0000-4000-8000-0000000000d1"] };
    expect(await code(await POST(post(body)))).toMatchObject({ code: "subscription_required", entitlement: "documents.analysis" });
  });

  it("learning insights need analytics.advanced", async () => {
    const { GET } = await import("./insights/route");
    expect(await code(await GET(new Request("http://x/api")))).toMatchObject({ code: "subscription_required", entitlement: "analytics.advanced" });
  });

  it("long scheduling horizons need scheduling.advanced; a week ahead stays free", async () => {
    const { POST } = await import("./planning/proposals/route");
    expect(await code(await POST(post({ trigger: "manual", horizonDays: 21 })))).toMatchObject({ code: "subscription_required", entitlement: "scheduling.advanced" });
    const week = await code(await POST(post({ trigger: "manual", horizonDays: 7 })));
    expect(week.code).not.toBe("subscription_required");
  });

  it("core organisation never needs Pro (task parsing)", async () => {
    const { POST } = await import("./tasks/parse/route");
    const r = await code(await POST(post({ text: "matemātikas mājasdarbs uz rītdienu" })));
    expect(r.code).not.toBe("subscription_required");
  });
});
