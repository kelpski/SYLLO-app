import { describe, expect, it } from "vitest";
import { buildPushMessages, ExpoPushSender, isExpoPushToken, loadPushConfig, pushAvailability, type ExpoPushMessage } from "../src/expoPush";
import type { PlannedNotification } from "../src/types";

function fetchStub(handler: (url: string, body: unknown) => { status?: number; json: unknown }) {
  const calls: Array<{ url: string; body: unknown; headers: Record<string, string> }> = [];
  const fn = async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url, body, headers: init?.headers as Record<string, string> });
    const r = handler(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  };
  return { fn, calls };
}

const msg = (i: number): ExpoPushMessage => ({ to: `ExponentPushToken[t${i}]`, title: "x", body: "y" });

describe("Expo push", () => {
  it("token is optional unless enhanced security is declared", () => {
    expect(pushAvailability(loadPushConfig({})).availability).toBe("available");
    expect(pushAvailability(loadPushConfig({ EXPO_PUSH_SECURITY_ENABLED: "true" }))).toEqual({ availability: "requires_configuration", reason: { key: "notifications.push.requiresConfiguration" } });
    expect(isExpoPushToken("ExponentPushToken[abc]")).toBe(true);
    expect(isExpoPushToken("garbage")).toBe(false);
  });

  it("sends in batches of 100, reports invalid tokens and retries rate-limited ones", async () => {
    const invalid: string[] = [];
    const stub = fetchStub((_url, body) => ({
      json: {
        data: (body as ExpoPushMessage[]).map((m) =>
          m.to === "ExponentPushToken[t5]"
            ? { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } }
            : m.to === "ExponentPushToken[t7]"
              ? { status: "error", message: "slow", details: { error: "MessageRateExceeded" } }
              : { status: "ok", id: `id-${m.to}` },
        ),
      },
    }));
    const sender = new ExpoPushSender({ config: { accessToken: "tok", securityEnabled: true }, fetch: stub.fn, onInvalidToken: (t) => void invalid.push(t) });
    const res = await sender.send(Array.from({ length: 250 }, (_, i) => msg(i)));
    expect(stub.calls.map((c) => (c.body as unknown[]).length)).toEqual([100, 100, 50]);
    expect(stub.calls[0]!.headers.authorization).toBe("Bearer tok");
    expect(res.invalidTokens).toEqual(["ExponentPushToken[t5]"]);
    expect(invalid).toEqual(["ExponentPushToken[t5]"]);
    expect(res.retry.map((m) => m.to)).toEqual(["ExponentPushToken[t7]"]);
    expect(res.tickets.filter((t) => t.ticketId)).toHaveLength(248);
  });

  it("retries whole batches on 5xx/429", async () => {
    const stub = fetchStub(() => ({ status: 503, json: {} }));
    const res = await new ExpoPushSender({ config: { accessToken: null, securityEnabled: false }, fetch: stub.fn }).send([msg(1)]);
    expect(res.retry).toHaveLength(1);
    expect(stub.calls[0]!.headers.authorization).toBeUndefined();
  });

  it("handles receipts and cleans up unregistered devices", async () => {
    const invalid: string[] = [];
    const stub = fetchStub(() => ({ json: { data: { a: { status: "ok" }, b: { status: "error", message: "x", details: { error: "DeviceNotRegistered" } }, c: { status: "error", details: { error: "MessageTooBig" } } } } }));
    const sender = new ExpoPushSender({ config: { accessToken: null, securityEnabled: false }, fetch: stub.fn, onInvalidToken: (t) => void invalid.push(t) });
    const r = await sender.getReceipts(new Map([["a", "TA"], ["b", "TB"], ["c", "TC"]]));
    expect(r.delivered).toEqual(["a"]);
    expect(r.failed).toEqual([{ ticketId: "b", error: "DeviceNotRegistered" }, { ticketId: "c", error: "MessageTooBig" }]);
    expect(invalid).toEqual(["TB"]);
  });

  it("builds messages carrying the dedupe key and deep link to every device", () => {
    const n: PlannedNotification = {
      dedupeKey: "homework_deadline:t1:2026-12-23:60",
      category: "homework_deadline",
      fireAt: "2026-12-23T05:00:00.000Z",
      title: { key: "k.title" },
      body: { key: "k.body" },
      deepLink: "werloo://tasks/t1",
      group: "task:t1",
      actions: ["complete", "snooze"],
      priority: "high",
      shiftedByQuietHours: false,
      expiresAt: "2026-12-23T06:00:00.000Z",
      data: { taskId: "t1" },
      contentHash: "h",
    };
    const msgs = buildPushMessages(n, [{ token: "ExponentPushToken[a]", platform: "ios" }, { token: "ExponentPushToken[b]", platform: "android" }, { token: "bad", platform: "ios" }], (m) => m.key, "lv", new Date("2026-12-23T04:00:00Z"));
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({ title: "k.title", priority: "high", channelId: "homework_deadline", categoryId: "complete_snooze", data: { dedupeKey: n.dedupeKey, deepLink: "werloo://tasks/t1", taskId: "t1" } });
    expect(msgs[0]!.expiration).toBe(Date.parse("2026-12-23T06:00:00.000Z") / 1000);
  });
});
