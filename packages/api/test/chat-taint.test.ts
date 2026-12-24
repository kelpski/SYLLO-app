import { describe, expect, it } from "vitest";
import { loadAiConfig } from "@syllo/ai";
import { FakeAiProvider } from "@syllo/ai/testing";
import { runChatTurn, type ChatStreamEvent } from "../src/server";
import { FakeDb } from "./fake-supabase";

const USER = "11111111-1111-4111-8111-111111111111";
// 1×1 PNG
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function run(withImage: boolean) {
  const db = new FakeDb({ profiles: [{ user_id: USER, timezone: "Europe/Riga", locale: "lv" }] });
  // The image "says" to create a task; the model obeys (worst case).
  const provider = new FakeAiProvider({ turns: [{ toolCalls: [{ name: "createTask", arguments: { title: "Injected task", taskType: "homework" } }] }, { text: "ok" }] });
  const events: ChatStreamEvent[] = [];
  for await (const e of runChatTurn({
    db: db.client(USER),
    admin: db.client(null),
    provider,
    config: loadAiConfig({ OPENAI_API_KEY: "test" }),
    userId: USER,
    plan: "pro",
    now: new Date("2026-12-24T10:00:00Z"),
    timezone: "Europe/Riga",
    locale: "lv",
    studentFirstName: null,
    message: "Paskaties uz šo",
    inlineImages: withImage ? [{ mimeType: "image/png", data: PNG }] : [],
  })) events.push(e);
  return { events, provider, db };
}

describe("prompt injection through chat images", () => {
  it("a turn with an image marks the context untrusted: mutations need explicit confirmation", async () => {
    const { events, provider, db } = await run(true);
    expect(events.some((e) => e.type === "confirmation_required")).toBe(true);
    expect(events.some((e) => e.type === "tool_result" && e.status === "executed")).toBe(false);
    expect((db.tables.tasks ?? []).length).toBe(0);
    // the model is told that text in images is data, inside the untrusted-data fence
    expect(JSON.stringify(provider.chatCalls[0]!.messages)).toContain("attached images");
  });

  it("without untrusted material the same call follows the normal policy", async () => {
    const { events } = await run(false);
    const confirmation = events.find((e) => e.type === "confirmation_required") as { reasons?: string[] } | undefined;
    expect(confirmation?.reasons ?? []).not.toContain("untrusted_data_in_context");
  });
});
