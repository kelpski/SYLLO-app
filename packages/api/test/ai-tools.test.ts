import { describe, expect, it } from "vitest";
import { createToolExecutor, sha256Hex, type ToolContext } from "@syllo/ai";
import { SupabaseActionLogStore } from "../src/ai/action-log-store";
import { createToolHandlers } from "../src/ai/tool-handlers";
import { FakeDb } from "./fake-supabase";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const now = new Date("2026-12-22T10:00:00Z");
const ctx = (userId = A, trigger: "user" | "untrusted_content" = "user"): ToolContext => ({ userId, locale: "lv", timezone: "Europe/Riga", now, turnOrigin: { trigger } });

const task = (id: string, user_id: string, extra: Record<string, unknown> = {}) => ({ id, user_id, title: `Task ${id}`, status: "todo", deleted_at: null, task_type: "homework", tags: [], locked_fields: [], progress_percent: 0, subject_id: null, due_date: "2026-12-23", due_time: null, original_instructions: null, ...extra });

function setup() {
  const fake = new FakeDb({ tasks: [task("t-a1", A), task("t-a2", A), task("t-b1", B, { title: "Secret of B" })], subjects: [] });
  const db = fake.client(A);
  const admin = fake.client(null);
  const handlers = createToolHandlers({ db, admin, provider: null });
  const store = new SupabaseActionLogStore(admin, () => now);
  const executor = createToolExecutor({ handlers, actionLog: store });
  return { fake, db, admin, handlers, store, executor };
}

describe("tool handlers: ownership", () => {
  it("never reads another student's task", async () => {
    const { handlers } = setup();
    await expect(handlers.getTaskDetails({ taskId: "t-b1" }, ctx())).rejects.toMatchObject({ messageKey: "ai.tools.notFound" });
    const list = (await handlers.getTasks({ limit: 20 }, ctx())) as { tasks: Array<{ id: string }> };
    expect(list.tasks.map((t) => t.id).sort()).toEqual(["t-a1", "t-a2"]);
  });

  it("rejects mutations naming a foreign id, even mixed with own ids", async () => {
    const { handlers, fake } = setup();
    await expect(handlers.completeTask.preview({ taskIds: ["t-a1", "t-b1"] }, ctx())).rejects.toMatchObject({ messageKey: "ai.tools.notFound" });
    await expect(handlers.completeTask.execute({ taskIds: ["t-b1"] }, ctx())).rejects.toBeTruthy();
    expect(fake.table("tasks").find((t) => t.id === "t-b1")!.status).toBe("todo");
  });

  it("even a service-role client cannot cross users (explicit user filter)", async () => {
    const fake = new FakeDb({ tasks: [task("t-b1", B)] });
    const handlers = createToolHandlers({ db: fake.client(null), admin: null, provider: null });
    await expect(handlers.deleteTask.execute({ taskIds: ["t-b1"] }, ctx(A))).rejects.toMatchObject({ messageKey: "ai.tools.notFound" });
  });
});

describe("confirmation flow", () => {
  it("deletion needs confirmation; only the token hash is stored; confirm executes once", async () => {
    const { executor, fake } = setup();
    const first = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t-a1"] } }, ctx());
    expect(first.status).toBe("confirmation_required");
    if (first.status !== "confirmation_required") return;
    const row = fake.table("ai_action_logs")[0]!;
    expect(row.status).toBe("previewed");
    expect(row.confirmation_token).toBe(await sha256Hex(first.confirmationToken));
    expect(JSON.stringify(row)).not.toContain(first.confirmationToken);
    expect(fake.table("tasks").find((t) => t.id === "t-a1")!.deleted_at).toBeNull();

    const confirmed = await executor.confirm(first.confirmationToken, ctx());
    expect(confirmed.status).toBe("executed");
    expect(fake.table("tasks").find((t) => t.id === "t-a1")!.deleted_at).not.toBeNull();
    expect(fake.table("ai_action_logs")[0]!.status).toBe("executed");
    expect(fake.table("ai_action_logs")[0]!.confirmation_token).toBeNull();

    const again = await executor.confirm(first.confirmationToken, ctx());
    expect(again.status).toBe("rejected");
  });

  it("another student cannot use the token", async () => {
    const { executor } = setup();
    const first = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t-a1"] } }, ctx());
    if (first.status !== "confirmation_required") throw new Error("expected confirmation");
    const stolen = await executor.confirm(first.confirmationToken, ctx(B));
    expect(stolen).toMatchObject({ status: "rejected", reason: "invalid_token" });
  });

  it("the claim is atomic: only one of two concurrent claims wins", async () => {
    const { executor, store } = setup();
    const first = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t-a2"] } }, ctx());
    if (first.status !== "confirmation_required") throw new Error("expected confirmation");
    const hash = await sha256Hex(first.confirmationToken);
    await store.findByConfirmationTokenHash(hash, A);
    const results = await Promise.all([store.claimPendingConfirmation(first.actionId, A), store.claimPendingConfirmation(first.actionId, A)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("expired tokens are refused", async () => {
    const { executor, fake } = setup();
    const first = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t-a2"] } }, ctx());
    if (first.status !== "confirmation_required") throw new Error("expected confirmation");
    fake.table("ai_action_logs")[0]!.confirmation_expires_at = "2026-12-22T09:00:00.000Z";
    expect(await executor.confirm(first.confirmationToken, ctx())).toMatchObject({ status: "rejected", reason: "token_expired" });
  });

  it("mutations triggered by imported content are rejected", async () => {
    const { executor, fake } = setup();
    const r = await executor.execute({ name: "completeTask", arguments: { taskIds: ["t-a1"] } }, ctx(A, "untrusted_content"));
    expect(r).toMatchObject({ status: "rejected", reason: "untrusted_origin" });
    expect(fake.table("tasks").find((t) => t.id === "t-a1")!.status).toBe("todo");
  });

  it("single completion executes directly and can be undone", async () => {
    const { executor, fake } = setup();
    const r = await executor.execute({ name: "completeTask", arguments: { taskIds: ["t-a1"] } }, ctx());
    expect(r.status).toBe("executed");
    if (r.status !== "executed") return;
    expect(fake.table("tasks").find((t) => t.id === "t-a1")!.status).toBe("completed");
    const undo = await executor.undo(r.actionId!, ctx());
    expect(undo.ok).toBe(true);
    expect(fake.table("tasks").find((t) => t.id === "t-a1")!.status).toBe("todo");
    expect(fake.table("ai_action_logs").find((x) => x.id === r.actionId)!.status).toBe("undone");
  });
});
