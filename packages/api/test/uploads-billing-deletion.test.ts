import { describe, expect, it, vi } from "vitest";
import { loadAiConfig } from "@syllo/ai";
import { FakeAiProvider } from "@syllo/ai/testing";
import { createApi, createLogger, type ResolvedSession } from "../src";
import {
  beginEvent,
  cleanUpBillingForDeletion,
  contentMatchesType,
  INLINE_UPLOAD_MAX_BYTES,
  LEDGER_IN_FLIGHT_MS,
  parseStagedPath,
  planUpload,
  readStagedUpload,
  revenueCatEventInWindow,
  runChatTurn,
  type StripeApi,
} from "../src/server";
import { FakeDb } from "./fake-supabase";

const UID = "a11ce000-0000-4000-8000-000000000001";
const OTHER = "b0b00000-0000-4000-8000-000000000002";
const FILE_ID = "0f8e4d2a-1b3c-4d5e-8f60-718293a4b5c6";
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

describe("planUpload", () => {
  it("chooses bucket and path on the server: <uid>/<purpose>/<uuid>.<ext>", () => {
    const p = planUpload(UID, { purpose: "import", mimeType: "image/PNG", size: 9 * 1024 * 1024 }, () => FILE_ID);
    expect(p).toEqual({ bucket: "imports", path: `${UID}/import/${FILE_ID}.png`, storagePath: `imports/${UID}/import/${FILE_ID}.png`, contentType: "image/png", maxBytes: 20 * 1024 * 1024 });
    expect(planUpload(UID, { purpose: "chat_image", mimeType: "image/jpeg", size: 1 }).bucket).toBe("attachments");
    expect(planUpload(UID, { purpose: "document", mimeType: "application/pdf", size: 1 }).bucket).toBe("documents");
  });

  it("enforces per-purpose types and size limits", () => {
    expect(() => planUpload(UID, { purpose: "chat_image", mimeType: "application/pdf", size: 10 })).toThrow(expect.objectContaining({ code: "validation_failed", details: expect.objectContaining({ reason: "unsupported_type" }) }));
    expect(() => planUpload(UID, { purpose: "import", mimeType: "text/html", size: 10 })).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "unsupported_type" }) }));
    expect(() => planUpload(UID, { purpose: "chat_image", mimeType: "image/png", size: 11 * 1024 * 1024 })).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "file_too_large" }) }));
    expect(() => planUpload(UID, { purpose: "import", mimeType: "image/png", size: 0 })).toThrow(expect.objectContaining({ details: expect.objectContaining({ reason: "empty_file" }) }));
    expect(planUpload(UID, { purpose: "document", mimeType: "application/pdf", size: 49 * 1024 * 1024 }).maxBytes).toBe(50 * 1024 * 1024);
  });
});

describe("parseStagedPath", () => {
  const own = `imports/${UID}/import/${FILE_ID}.png`;
  it("accepts the caller's own server-made paths and derives the type from them", () => {
    expect(parseStagedPath(UID, own, ["import"])).toMatchObject({ bucket: "imports", path: `${UID}/import/${FILE_ID}.png`, purpose: "import", mimeType: "image/png" });
  });
  it.each([
    [`imports/${OTHER}/import/${FILE_ID}.png`, "not_owner"],
    [`attachments/${UID}/chat_image/${FILE_ID}.png`, "wrong_purpose"],
    [`documents/${UID}/import/${FILE_ID}.png`, "wrong_purpose"],
    [`imports/${UID}/import/../${OTHER}/x.png`, "invalid_storage_path"],
    [`imports/${UID}/batch/1-scan.png`, "invalid_storage_path"],
    [`imports/${UID}/import/${FILE_ID}.html`, "invalid_storage_path"],
    [`imports/${UID}/import/${FILE_ID}.png?x=1`, "invalid_storage_path"],
  ])("refuses %s (%s)", (path, reason) => {
    expect(() => parseStagedPath(UID, path, ["import"])).toThrow(expect.objectContaining({ code: "forbidden", details: { reason } }));
  });
});

describe("contentMatchesType", () => {
  it("checks magic bytes for binary types and NUL-free text", () => {
    expect(contentMatchesType("image/png", PNG)).toBe(true);
    expect(contentMatchesType("image/png", HTML)).toBe(false);
    expect(contentMatchesType("application/pdf", PDF)).toBe(true);
    expect(contentMatchesType("application/vnd.openxmlformats-officedocument.wordprocessingml.document", Uint8Array.of(0x50, 0x4b, 3, 4, 0))).toBe(true);
    expect(contentMatchesType("text/plain", new TextEncoder().encode("Mājasdarbs"))).toBe(true);
    expect(contentMatchesType("text/plain", Uint8Array.of(0x41, 0, 0x42))).toBe(false);
  });
});

describe("readStagedUpload", () => {
  function staged(bytes: Uint8Array, path = `${UID}/import/${FILE_ID}.png`) {
    const fake = new FakeDb();
    fake.table("storage:imports").push({ path, body: bytes });
    return fake.client(null) as never;
  }
  it("re-checks owner, size and magic bytes after the client upload", async () => {
    const f = await readStagedUpload(staged(PNG), UID, `imports/${UID}/import/${FILE_ID}.png`, ["import"]);
    expect(f.mimeType).toBe("image/png");
    expect(f.bytes).toEqual(PNG);
    await expect(readStagedUpload(staged(HTML), UID, `imports/${UID}/import/${FILE_ID}.png`, ["import"])).rejects.toMatchObject({ details: { reason: "type_mismatch" } });
    await expect(readStagedUpload(staged(PNG), UID, `imports/${UID}/import/${FILE_ID}.png`, ["import"], 10)).rejects.toMatchObject({ details: { reason: "file_too_large" } });
    await expect(readStagedUpload(staged(PNG), OTHER, `imports/${UID}/import/${FILE_ID}.png`, ["import"])).rejects.toMatchObject({ code: "forbidden" });
    await expect(readStagedUpload(staged(PNG, "elsewhere.png"), UID, `imports/${UID}/import/${FILE_ID}.png`, ["import"])).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("chat attachments uploaded directly", () => {
  async function chat(bytes: Uint8Array) {
    const fake = new FakeDb({ profiles: [{ user_id: UID, timezone: "Europe/Riga", locale: "lv" }] });
    fake.table("storage:attachments").push({ path: `${UID}/chat_image/${FILE_ID}.png`, body: bytes });
    const provider = new FakeAiProvider({ turns: [{ text: "ok" }] });
    const run = async () => {
      for await (const _ of runChatTurn({
        db: fake.client(UID),
        admin: fake.client(null),
        provider,
        config: loadAiConfig({ OPENAI_API_KEY: "test" }),
        userId: UID,
        plan: "pro",
        now: new Date("2026-12-24T10:00:00Z"),
        timezone: "Europe/Riga",
        locale: "lv",
        studentFirstName: null,
        message: "Kas te ir?",
        // the declared type is ignored for staged paths; the server derives it from the path
        attachments: [{ storagePath: `attachments/${UID}/chat_image/${FILE_ID}.png`, mimeType: "text/plain" }],
      }));
    };
    return { run, provider };
  }
  it("a real PNG reaches the model as an image", async () => {
    const { run, provider } = await chat(PNG);
    await run();
    expect(JSON.stringify(provider.chatCalls[0]!.messages)).toContain(`https://signed/${UID}/chat_image/${FILE_ID}.png`);
  });
  it("a file whose bytes are not an image is refused", async () => {
    const { run } = await chat(HTML);
    await expect(run()).rejects.toMatchObject({ code: "validation_failed" });
  });
});

describe("inline bodies above ~4 MB", () => {
  it("are refused with a hint to use POST /api/v1/uploads", async () => {
    const session = { user: { id: UID, email: null, role: "authenticated", aal: null, sessionId: null, isAnonymous: false, claims: {} }, supabase: {}, accessToken: "t", via: "bearer" } as ResolvedSession<object>;
    const { createHandler } = createApi<object>({ resolveSession: async () => session, logger: createLogger({ sink: () => {} }) });
    const { z } = await import("zod");
    const h = createHandler({ name: "t", auth: "user", schema: z.object({ data: z.string() }), maxBodyBytes: INLINE_UPLOAD_MAX_BYTES, bodyTooLarge: { reason: "use_direct_upload", messageKey: "import.errors.useDirectUpload" }, handler: () => "ok" });
    const res = await h(new Request("https://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: "a".repeat(INLINE_UPLOAD_MAX_BYTES) }) }));
    expect(res.status).toBe(422); // validation_failed
    expect(((await res.json()) as any).error.details).toEqual({ reason: "use_direct_upload", maxBytes: INLINE_UPLOAD_MAX_BYTES, messageKey: "import.errors.useDirectUpload" });
  });
});

describe("RevenueCat replay protection", () => {
  const now = Date.UTC(2026, 11, 24, 12);
  it("accepts only events inside the window", () => {
    expect(revenueCatEventInWindow(now - 60_000, now, 72)).toBe(true);
    expect(revenueCatEventInWindow(now - 71 * 3_600_000, now, 72)).toBe(true);
    expect(revenueCatEventInWindow(now - 73 * 3_600_000, now, 72)).toBe(false);
    expect(revenueCatEventInWindow(now + 10 * 60_000, now, 72)).toBe(false);
    expect(revenueCatEventInWindow(Number.NaN, now, 72)).toBe(false);
  });

  it("a second delivery while the first is still processing is reported in progress, not run twice", async () => {
    const fake = new FakeDb();
    const admin = fake.client(null);
    const t = new Date(now);
    const first = await beginEvent(admin, { provider: "revenuecat", eventId: "rc_1", type: "RENEWAL", payload: {} }, t);
    expect(first).toMatchObject({ duplicate: false, inProgress: false });
    fake.table("billing_events")[0]!.received_at = t.toISOString();
    const concurrent = await beginEvent(admin, { provider: "revenuecat", eventId: "rc_1", type: "RENEWAL", payload: {} }, new Date(now + 1000));
    expect(concurrent).toMatchObject({ duplicate: false, inProgress: true });
    // a delivery that never finished (crashed) is retried after the in-flight window
    const later = await beginEvent(admin, { provider: "revenuecat", eventId: "rc_1", type: "RENEWAL", payload: {} }, new Date(now + LEDGER_IN_FLIGHT_MS + 1));
    expect(later).toMatchObject({ duplicate: false, inProgress: false });
  });
});

describe("billing clean-up on account deletion", () => {
  function setup() {
    const fake = new FakeDb({
      subscriptions: [
        { id: "s1", user_id: UID, provider: "stripe", provider_subscription_id: "sub_1", status: "active", cancel_at_period_end: false, current_period_end: "2027-01-10T00:00:00Z", metadata: {} },
        { id: "s2", user_id: UID, provider: "revenuecat", provider_subscription_id: "rc_tx_1", status: "active", cancel_at_period_end: false, current_period_end: "2027-01-20T00:00:00Z", metadata: { store: "APP_STORE" } },
        { id: "s3", user_id: UID, provider: "revenuecat", provider_subscription_id: "rc_tx_2", status: "canceled", cancel_at_period_end: true, current_period_end: "2027-01-05T00:00:00Z", metadata: { store: "PLAY_STORE" } },
        { id: "s4", user_id: OTHER, provider: "revenuecat", provider_subscription_id: "rc_tx_3", status: "active", cancel_at_period_end: false, metadata: { store: "PLAY_STORE" } },
      ],
      billing_customers: [{ user_id: UID, provider: "stripe", provider_customer_id: "cus_1" }, { user_id: OTHER, provider: "stripe", provider_customer_id: "cus_2" }],
    });
    const stripe = { cancelSubscription: vi.fn(async (id: string) => ({ id }) as never), deleteCustomer: vi.fn(async (id: string) => ({ id, deleted: true })) } as unknown as StripeApi & { cancelSubscription: ReturnType<typeof vi.fn>; deleteCustomer: ReturnType<typeof vi.fn> };
    return { fake, admin: fake.client(null) as never, stripe };
  }

  it("cancels Stripe, deletes the customer and the RevenueCat subscriber, and reports a renewing store subscription", async () => {
    const { fake, admin, stripe } = setup();
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    const r = await cleanUpBillingForDeletion({ admin, stripe, revenueCatSecretApiKey: "sk_rc_secret", fetch: fetchFn as never }, UID);
    expect(stripe.cancelSubscription).toHaveBeenCalledWith("sub_1");
    expect(stripe.deleteCustomer).toHaveBeenCalledWith("cus_1");
    expect(fake.table("billing_customers").map((c) => c.provider_customer_id)).toEqual(["cus_2"]);
    expect(fetchFn).toHaveBeenCalledWith(`https://api.revenuecat.com/v1/subscribers/${UID}`, expect.objectContaining({ method: "DELETE", headers: expect.objectContaining({ authorization: "Bearer sk_rc_secret" }) }));
    expect(r).toEqual({
      stripe: { subscriptionsCancelled: 1, customersDeleted: 1 },
      revenueCat: "deleted",
      // the canceled Play subscription does not renew; the other user's never counts
      storeSubscription: { active: true, stores: ["app_store"], renewsAt: "2027-01-20T00:00:00Z" },
    });
  });

  it("without REVENUECAT_SECRET_API_KEY logs requires_configuration and continues; RevenueCat errors never block deletion", async () => {
    const warn = vi.fn();
    const error = vi.fn();
    const logger = { ...createLogger({ sink: () => {} }), warn, error };
    const a = setup();
    expect((await cleanUpBillingForDeletion({ admin: a.admin, stripe: null, revenueCatSecretApiKey: null, logger }, UID)).revenueCat).toBe("requires_configuration");
    expect(warn).toHaveBeenCalledWith("account.delete.revenuecat_requires_configuration", expect.anything());
    const b = setup();
    const r = await cleanUpBillingForDeletion({ admin: b.admin, stripe: null, revenueCatSecretApiKey: "k", fetch: (async () => new Response("", { status: 500 })) as never, logger }, UID);
    expect(r.revenueCat).toBe("failed");
    expect(error).toHaveBeenCalled();
    const c = setup();
    expect((await cleanUpBillingForDeletion({ admin: c.admin, stripe: null, revenueCatSecretApiKey: "k", fetch: (async () => new Response("", { status: 404 })) as never }, UID)).revenueCat).toBe("not_found");
  });

  it("an already deleted Stripe customer is fine; a Stripe outage aborts the deletion", async () => {
    const ok = setup();
    ok.stripe.deleteCustomer.mockRejectedValueOnce(new Error("stripe /v1/customers/cus_1: 404 No such customer"));
    await expect(cleanUpBillingForDeletion({ admin: ok.admin, stripe: ok.stripe, revenueCatSecretApiKey: null }, UID)).resolves.toMatchObject({ stripe: { customersDeleted: 1 } });
    const down = setup();
    down.stripe.cancelSubscription.mockRejectedValueOnce(new Error("stripe /v1/subscriptions/sub_1: 500"));
    await expect(cleanUpBillingForDeletion({ admin: down.admin, stripe: down.stripe, revenueCatSecretApiKey: null }, UID)).rejects.toMatchObject({ code: "unavailable" });
    expect(down.fake.table("billing_customers")).toHaveLength(2);
  });
});
