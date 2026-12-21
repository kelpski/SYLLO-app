import { describe, expect, it } from "vitest";
import { ToolExecutor, evaluateConfirmation, toModelToolOutput } from "../src/tools/executor";
import { InMemoryActionLogStore } from "../src/tools/memoryStore";
import { toProviderToolSpecs, TOOL_NAMES } from "../src/tools/definitions";
import { wrapUntrusted } from "../src/safety";
import { ctx, makeHandlers, NO_IMPACT } from "./helpers";

function setup(opts: { tokenTtlMs?: number } = {}) {
  const handlers = makeHandlers();
  const store = new InMemoryActionLogStore();
  const executor = new ToolExecutor({ handlers, actionLog: store, ...opts });
  return { handlers, store, executor };
}

describe("ToolExecutor — validation", () => {
  it("rejects unknown tools", async () => {
    const { executor } = setup();
    const r = await executor.execute({ name: "dropDatabase", arguments: {} }, ctx());
    expect(r).toMatchObject({ status: "rejected", reason: "unknown_tool" });
  });

  it("validates input with zod before calling handlers", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "createTask", arguments: { title: "", taskType: "nope" } }, ctx());
    expect(r.status).toBe("invalid_input");
    expect(handlers.log.executed).toHaveLength(0);
    const bad = await executor.execute({ name: "getTasks", arguments: "{not json" }, ctx());
    expect(bad.status).toBe("invalid_input");
  });

  it("runs queries directly and applies defaults", async () => {
    const { executor } = setup();
    const r = await executor.execute({ name: "getTasks", arguments: "{}" }, ctx());
    expect(r).toMatchObject({ status: "executed", mutating: false, untrustedContent: false });
  });

  it("marks tools that return imported content as untrusted and fences them for the model", async () => {
    const { executor } = setup();
    const r = await executor.execute({ name: "getTaskDetails", arguments: { taskId: "t1" } }, ctx());
    expect(r.status === "executed" && r.untrustedContent).toBe(true);
    const out = toModelToolOutput(r, (c, l) => wrapUntrusted(c, l, { nonce: "n1" }));
    expect(out).toContain('<<<UNTRUSTED_DATA label="getTaskDetails result" id="n1">>>');
  });

  it("converts every tool to a JSON-schema function spec", () => {
    const specs = toProviderToolSpecs();
    expect(specs).toHaveLength(TOOL_NAMES.length);
    for (const s of specs) {
      expect(s.parameters.type).toBe("object");
      expect(s.parameters).not.toHaveProperty("$schema");
    }
    const create = specs.find((s) => s.name === "createTask")!;
    expect((create.parameters.required as string[]).sort()).toEqual(["taskType", "title"]);
  });
});

describe("ToolExecutor — confirmation policy", () => {
  it("executes a simple single-task mutation directly and logs it with undo", async () => {
    const { executor, store, handlers } = setup();
    const r = await executor.execute({ name: "createTask", arguments: { title: "MD fizikā", taskType: "homework" } }, ctx());
    expect(r).toMatchObject({ status: "executed", mutating: true, undoAvailable: true });
    expect(handlers.log.executed).toHaveLength(1);
    const entry = [...store.entries.values()][0]!;
    expect(entry).toMatchObject({ status: "executed", toolName: "createTask", userId: "user-1" });
    expect(entry.undo).not.toBeNull();
  });

  it("always requires confirmation for deletions", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    expect(r.status).toBe("confirmation_required");
    expect(handlers.log.executed).toHaveLength(0);
  });

  it("requires confirmation for bulk changes and multi-task deadline changes", async () => {
    const { executor } = setup();
    const bulk = await executor.execute({ name: "completeTask", arguments: { taskIds: ["a", "b"] } }, ctx());
    expect(bulk.status === "confirmation_required" && bulk.reasons).toContain("bulk");
    const deadlines = await executor.execute({ name: "updateTask", arguments: { taskIds: ["a", "b"], changes: { dueDate: "2027-01-05" } } }, ctx());
    expect(deadlines.status === "confirmation_required" && deadlines.reasons).toEqual(expect.arrayContaining(["bulk", "deadline_change_multi"]));
    const single = await executor.execute({ name: "updateTask", arguments: { taskIds: ["a"], changes: { dueDate: "2027-01-05" } } }, ctx());
    expect(single.status).toBe("executed");
  });

  it("evaluates impact rules", () => {
    expect(evaluateConfirmation({ when: ["external_calendar_write"] }, { ...NO_IMPACT, externalCalendarWrites: 1 }, false)).toEqual(["external_calendar_write"]);
    expect(evaluateConfirmation({ when: ["protected_commitment"] }, { ...NO_IMPACT, protectedCommitments: 2 }, false)).toEqual(["protected_commitment"]);
    expect(evaluateConfirmation("never", { ...NO_IMPACT, deletions: 1 }, false)).toEqual(["deletion"]);
    expect(evaluateConfirmation({ when: [] }, NO_IMPACT, true)).toEqual(["untrusted_data_in_context"]);
    expect(evaluateConfirmation({ when: ["bulk"] }, NO_IMPACT, false)).toEqual([]);
  });

  it("does not leak the confirmation token to the model", async () => {
    const { executor } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error("expected confirmation");
    const out = toModelToolOutput(r, wrapUntrusted);
    expect(out).not.toContain(r.confirmationToken);
    expect(out).toContain("confirmation_required");
  });
});

describe("ToolExecutor — confirmation tokens", () => {
  it("executes once with a valid token and rejects replay", async () => {
    const { executor, handlers, store } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error("expected confirmation");
    // Only the token hash is stored.
    const stored = store.entries.get(r.actionId)!;
    expect(stored.confirmationTokenHash).not.toBe(r.confirmationToken);
    expect(stored.confirmationTokenHash).toMatch(/^[0-9a-f]{64}$/);

    const ok = await executor.confirm(r.confirmationToken, ctx());
    expect(ok).toMatchObject({ status: "executed", actionId: r.actionId });
    expect(handlers.log.executed).toEqual([{ tool: "deleteTask", input: { taskIds: ["t1"] } }]);

    const replay = await executor.confirm(r.confirmationToken, ctx());
    expect(replay).toMatchObject({ status: "rejected" });
    expect(handlers.log.executed).toHaveLength(1);
  });

  it("binds tokens to the user", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error();
    const other = await executor.confirm(r.confirmationToken, ctx({ userId: "user-2" }));
    expect(other).toMatchObject({ status: "rejected", reason: "invalid_token" });
    expect(handlers.log.executed).toHaveLength(0);
  });

  it("binds tokens to tool and arguments", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error();
    const swapped = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1", "t2"] }, confirmationToken: r.confirmationToken }, ctx());
    expect(swapped).toMatchObject({ status: "rejected", reason: "token_mismatch" });
    const otherTool = await executor.execute({ name: "completeTask", arguments: { taskIds: ["t1"] }, confirmationToken: r.confirmationToken }, ctx());
    expect(otherTool).toMatchObject({ status: "rejected", reason: "token_mismatch" });
    expect(handlers.log.executed).toHaveLength(0);
    // the right call still works
    const ok = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] }, confirmationToken: r.confirmationToken }, ctx());
    expect(ok.status).toBe("executed");
  });

  it("expires tokens", async () => {
    const { executor, handlers, store } = setup({ tokenTtlMs: 60_000 });
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error();
    const later = ctx({ now: new Date("2026-12-21T12:01:01Z") });
    expect(await executor.confirm(r.confirmationToken, later)).toMatchObject({ status: "rejected", reason: "token_expired" });
    expect(store.entries.get(r.actionId)!.status).toBe("expired");
    expect(handlers.log.executed).toHaveLength(0);
  });

  it("rejects forged tokens", async () => {
    const { executor } = setup();
    expect(await executor.confirm("forged", ctx())).toMatchObject({ status: "rejected", reason: "invalid_token" });
  });

  it("can decline a pending confirmation", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "deleteTask", arguments: { taskIds: ["t1"] } }, ctx());
    if (r.status !== "confirmation_required") throw new Error();
    expect(await executor.decline(r.confirmationToken, ctx())).toBe(true);
    expect((await executor.confirm(r.confirmationToken, ctx())).status).toBe("rejected");
    expect(handlers.log.executed).toHaveLength(0);
  });
});

describe("ToolExecutor — untrusted origin", () => {
  it("rejects mutating tools when the turn was triggered by untrusted content", async () => {
    const { executor, handlers, store } = setup();
    const r = await executor.execute(
      { name: "createTask", arguments: { title: "x", taskType: "homework" } },
      ctx({ turnOrigin: { trigger: "untrusted_content" } }),
    );
    expect(r).toMatchObject({ status: "rejected", reason: "untrusted_origin" });
    expect(handlers.log.executed).toHaveLength(0);
    expect([...store.entries.values()][0]).toMatchObject({ status: "rejected", origin: "untrusted_content" });
  });

  it("rejects mutations from system jobs but allows queries", async () => {
    const { executor } = setup();
    const sys = ctx({ turnOrigin: { trigger: "system" } });
    expect((await executor.execute({ name: "completeTask", arguments: { taskIds: ["a"] } }, sys)).status).toBe("rejected");
    expect((await executor.execute({ name: "getTasks", arguments: {} }, sys)).status).toBe("executed");
  });

  it("escalates to confirmation when untrusted data entered the context", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute(
      { name: "createTask", arguments: { title: "x", taskType: "homework" } },
      ctx({ turnOrigin: { trigger: "user", taintedByUntrustedData: true } }),
    );
    expect(r.status === "confirmation_required" && r.reasons).toContain("untrusted_data_in_context");
    expect(handlers.log.executed).toHaveLength(0);
  });
});

describe("ToolExecutor — undo", () => {
  it("undoes an executed action within the window", async () => {
    const { executor, handlers } = setup();
    const r = await executor.execute({ name: "createTask", arguments: { title: "x", taskType: "homework" } }, ctx());
    if (r.status !== "executed" || !r.actionId) throw new Error();
    const u = await executor.undo(r.actionId, ctx());
    expect(u.ok).toBe(true);
    expect(handlers.log.undone).toHaveLength(1);
    expect((await executor.undo(r.actionId, ctx())).ok).toBe(false);
  });

  it("refuses undo after the window or for another user", async () => {
    const { executor } = setup();
    const r = await executor.execute({ name: "createTask", arguments: { title: "x", taskType: "homework" } }, ctx());
    if (r.status !== "executed" || !r.actionId) throw new Error();
    expect(await executor.undo(r.actionId, ctx({ userId: "user-2" }))).toMatchObject({ ok: false, reason: "not_undoable" });
    expect(await executor.undo(r.actionId, ctx({ now: new Date("2026-12-23T12:00:00Z") }))).toMatchObject({ ok: false, reason: "undo_window_passed" });
  });
});
