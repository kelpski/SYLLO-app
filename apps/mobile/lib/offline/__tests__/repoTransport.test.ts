import { RepositoryError } from "@syllo/database";
import { describe, expect, it } from "vitest";

import { MemoryQueueStore } from "../memoryStore";
import { MutationQueue } from "../queue";
import { createRepoTransport, type RepoAdapter } from "../repoTransport";
import type { Row } from "../types";

/** In-memory "database" with optimistic concurrency, behaving like the repositories. */
function fakeDb(online = true) {
  const rows = new Map<string, Row>();
  const calls: string[] = [];
  const idempotency = new Map<string, string>();
  let netDown = false;
  const repos: RepoAdapter = {
    async create(entity, id, payload, key) {
      calls.push(`create:${entity}:${id}`);
      if (netDown) throw new RepositoryError("network", "Network request failed", { operation: "create" });
      if (idempotency.has(key)) return rows.get(idempotency.get(key)!)!;
      if (payload.title === "") throw new RepositoryError("validation", "title required", { operation: "create" });
      const row = { ...payload, id, version: 1 };
      rows.set(id, row);
      idempotency.set(key, id);
      return row;
    },
    async update(entity, id, patch, expected) {
      calls.push(`update:${entity}:${id}@${expected}`);
      if (netDown) throw new RepositoryError("network", "Network request failed", { operation: "update" });
      const row = rows.get(id);
      if (!row) throw new RepositoryError("not_found", "missing", { operation: "update" });
      if (expected !== undefined && row.version !== expected) throw new RepositoryError("stale_version", "stale", { operation: "update" });
      const next = { ...row, ...patch, version: (row.version as number) + 1 };
      rows.set(id, next);
      return next;
    },
    async remove(entity, id) {
      calls.push(`delete:${entity}:${id}`);
      if (!rows.has(id)) throw new RepositoryError("not_found", "missing", { operation: "delete" });
      rows.delete(id);
    },
    async get(_entity, id) {
      return rows.get(id) ?? null;
    },
  };
  return {
    rows,
    calls,
    repos,
    setNetDown: (v: boolean) => {
      netDown = v;
    },
    isOnline: async () => online && !netDown,
  };
}

function setup(db: ReturnType<typeof fakeDb>) {
  let n = 0;
  let t = 1_000;
  const queue = new MutationQueue({
    store: new MemoryQueueStore(),
    userId: "u",
    generateId: () => `m${++n}`,
    now: () => t,
    backoff: { random: () => 1 },
  });
  const transport = createRepoTransport({ repos: db.repos, isOnline: db.isOnline });
  return { queue, transport, advance: (ms: number) => (t += ms) };
}

describe("offline replay through the repositories", () => {
  it("replays an offline create → edit → complete chain in order with rebased versions", async () => {
    const db = fakeDb();
    const { queue, transport } = setup(db);
    await queue.enqueue({ userId: "u", entity: "task", entityId: "t1", op: "create", payload: { title: "Bioloģija: 5. nod." } });
    await queue.enqueue({ userId: "u", entity: "task", entityId: "t1", op: "update", payload: { title: "Bioloģija: 5.–6. nod." } });
    await queue.enqueue({ userId: "u", entity: "task", entityId: "t1", op: "update", payload: { status: "completed" } });
    const r = await queue.drain(transport);
    expect(r).toMatchObject({ succeeded: 3, conflicts: 0 });
    expect(db.calls).toEqual(["create:task:t1", "update:task:t1@1", "update:task:t1@2"]);
    expect(db.rows.get("t1")).toMatchObject({ title: "Bioloģija: 5.–6. nod.", status: "completed", version: 3 });
  });

  it("treats stale_version as a conflict and carries the server row", async () => {
    const db = fakeDb();
    db.rows.set("t1", { id: "t1", title: "Server title", version: 4 });
    const { queue, transport } = setup(db);
    const m = await queue.enqueue({ userId: "u", entity: "task", entityId: "t1", op: "update", payload: { title: "Mine" }, baseVersion: 3 });
    await queue.drain(transport);
    const [stored] = await queue.list();
    expect(stored).toMatchObject({ id: m.id, status: "conflict", conflict: { serverVersion: 4, serverRow: { title: "Server title" } } });
    // "Keep mine" re-sends on top of version 4 and wins.
    await queue.resolveConflict(m.id, "keep_local");
    await queue.drain(transport);
    expect(db.rows.get("t1")).toMatchObject({ title: "Mine", version: 5 });
    expect(await queue.list()).toEqual([]);
  });

  it("is idempotent when a create is replayed after a lost response", async () => {
    const db = fakeDb();
    const transport = createRepoTransport({ repos: db.repos, isOnline: db.isOnline });
    const m = {
      id: "same-key", seq: 1, userId: "u", entity: "task" as const, entityId: "t9", op: "create" as const, payload: { title: "Fizika" },
      baseVersion: null, status: "in_flight" as const, attempts: 0, nextAttemptAt: 0, lastError: null, lastErrorCode: null,
      conflict: null, createdAt: 0, updatedAt: 0,
    };
    await transport(m);
    const second = await transport(m);
    expect(second).toMatchObject({ kind: "ok", version: 1 });
    expect([...db.rows.keys()]).toEqual(["t9"]);
  });

  it("stops while offline and resumes after reconnect", async () => {
    const db = fakeDb();
    const { queue, transport } = setup(db);
    db.setNetDown(true);
    await queue.enqueue({ userId: "u", entity: "task", entityId: "t1", op: "create", payload: { title: "Ķīmija" } });
    const r1 = await queue.drain(transport);
    expect(r1.stoppedBy).toBe("offline");
    expect((await queue.list())[0]).toMatchObject({ status: "pending", attempts: 0 });
    db.setNetDown(false);
    const r2 = await queue.drain(transport);
    expect(r2.succeeded).toBe(1);
  });

  it("parks validation errors as failed and treats deleting a missing row as done", async () => {
    const db = fakeDb();
    const { queue, transport } = setup(db);
    await queue.enqueue({ userId: "u", entity: "task", entityId: "bad", op: "create", payload: { title: "" } });
    await queue.enqueue({ userId: "u", entity: "subtask", entityId: "gone", op: "delete", payload: {} });
    await queue.drain(transport);
    const left = await queue.list();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ entityId: "bad", status: "failed", lastErrorCode: "validation" });
  });

  it("reports a row deleted elsewhere as a permanent failure, not a silent overwrite", async () => {
    const db = fakeDb();
    const transport = createRepoTransport({ repos: db.repos, isOnline: db.isOnline });
    db.rows.set("x", { id: "x", version: 2 });
    db.rows.delete("x");
    const res = await transport({
      id: "k", seq: 1, userId: "u", entity: "task", entityId: "x", op: "update", payload: { title: "a" }, baseVersion: 1,
      status: "in_flight", attempts: 0, nextAttemptAt: 0, lastError: null, lastErrorCode: null, conflict: null, createdAt: 0, updatedAt: 0,
    });
    expect(res).toMatchObject({ kind: "fatal", code: "not_found" });
  });
});
