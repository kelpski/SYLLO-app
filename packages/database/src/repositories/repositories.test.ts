import { describe, expect, it } from "vitest";
import type { SylloClient } from "../client";
import { RepositoryError } from "../errors";
import { createTask, listTasks, updateTask } from "./tasks";

type Call = [method: string, ...args: unknown[]];

/** Records the PostgREST builder chain and resolves with queued responses. */
function fakeClient(responses: Array<{ data: unknown; error: unknown }>) {
  const calls: Call[][] = [];
  const client = {
    from(table: string) {
      const chain: Call[] = [["from", table]];
      calls.push(chain);
      const builder: Record<string, unknown> = {};
      const record =
        (method: string) =>
        (...args: unknown[]) => {
          chain.push([method, ...args]);
          return builder;
        };
      for (const m of ["select", "insert", "update", "eq", "neq", "in", "is", "not", "gte", "lte", "gt", "lt", "order", "limit", "single", "maybeSingle"]) {
        builder[m] = record(m);
      }
      builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(responses.shift() ?? { data: null, error: null }).then(resolve, reject);
      return builder;
    },
  };
  return { client: client as unknown as SylloClient, calls };
}

describe("listTasks", () => {
  it("translates the today view into date-only filters in the student's timezone", async () => {
    const { client, calls } = fakeClient([{ data: [], error: null }]);
    await listTasks(client, { view: "today", timeZone: "Europe/Riga", now: new Date("2026-12-21T22:30:00Z") });
    const chain = calls[0]!;
    expect(chain).toContainEqual(["from", "tasks"]);
    expect(chain).toContainEqual(["in", "status", ["todo", "in_progress"]]);
    expect(chain).toContainEqual(["is", "deleted_at", null]);
    expect(chain).toContainEqual(["gte", "due_date", "2026-12-22"]);
    expect(chain).toContainEqual(["lte", "due_date", "2026-12-22"]);
  });

  it("filters by subject", async () => {
    const { client, calls } = fakeClient([{ data: [], error: null }]);
    await listTasks(client, { view: "all", timeZone: "Europe/Riga", subjectId: "s1" });
    expect(calls[0]).toContainEqual(["eq", "subject_id", "s1"]);
    expect(calls[0]!.some(([m, col]) => m === "gte" && col === "due_date")).toBe(false);
  });
});

describe("updateTask", () => {
  it("locks edited fields and guards on version", async () => {
    const { client, calls } = fakeClient([
      { data: { locked_fields: ["title"] }, error: null },
      { data: { id: "t1", version: 4 }, error: null },
    ]);
    await updateTask(client, "t1", { due_date: "2026-12-23" }, { expectedVersion: 3 });
    const update = calls[1]!;
    expect(update).toContainEqual(["update", { due_date: "2026-12-23", locked_fields: ["due_date", "title"] }]);
    expect(update).toContainEqual(["eq", "version", 3]);
  });

  it("reports stale_version when another device won", async () => {
    const { client } = fakeClient([{ data: null, error: null }]);
    await expect(
      updateTask(client, "t1", { status: "completed" }, { expectedVersion: 1, lockEditedFields: false }),
    ).rejects.toMatchObject({ code: "stale_version" } satisfies Partial<RepositoryError>);
  });
});

describe("createTask", () => {
  it("returns the existing task when an idempotent retry conflicts", async () => {
    const existing = { id: "t-existing" };
    const { client, calls } = fakeClient([
      { data: null, error: { message: "duplicate key value", code: "23505" } },
      { data: existing, error: null },
    ]);
    await expect(createTask(client, { title: "Uzdevums", idempotency_key: "idem-12345678" })).resolves.toBe(existing);
    expect(calls[1]).toContainEqual(["eq", "idempotency_key", "idem-12345678"]);
  });

  it("surfaces other conflicts", async () => {
    const { client } = fakeClient([{ data: null, error: { message: "duplicate key value", code: "23505" } }]);
    await expect(createTask(client, { title: "Uzdevums" })).rejects.toMatchObject({ code: "conflict" });
  });
});
