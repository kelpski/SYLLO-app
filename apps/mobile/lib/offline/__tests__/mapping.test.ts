import { describe, expect, it } from "vitest";

import { ApiError, codeFromStatus, errorFromResponse, parseRetryAfter } from "../../apiErrors";
import { applyPendingMutations } from "../overlay";
import { deriveSyncStatus } from "../syncStatus";
import type { Mutation, QueueSummary } from "../types";

const base: Mutation = {
  id: "idem-1",
  seq: 1,
  userId: "u",
  entity: "task",
  entityId: "t1",
  op: "update",
  payload: { title: "New" },
  baseVersion: 2,
  status: "pending",
  attempts: 0,
  nextAttemptAt: 0,
  lastError: null,
  lastErrorCode: null,
  conflict: null,
  createdAt: 0,
  updatedAt: 0,
};

describe("api errors", () => {
  it("parses envelopes and falls back to status codes", () => {
    const headers = { get: (n: string) => (n === "retry-after" ? "7" : null) };
    const e = errorFromResponse(402, { error: { code: "subscription_required", message: "Pro only" } }, headers);
    expect(e).toMatchObject({ code: "subscription_required", message: "Pro only", status: 402, retryAfterMs: 7000 });
    expect(errorFromResponse(503, "oops", { get: () => null }).code).toBe("unavailable");
    expect(codeFromStatus(422)).toBe("validation_failed");
    expect(new ApiError("timeout", "t").retryable).toBe(true);
    expect(new ApiError("validation_failed", "t").retryable).toBe(false);
  });

  it("parses Retry-After dates", () => {
    expect(parseRetryAfter("Thu, 01 Jan 1970 00:00:10 GMT", 4000)).toBe(6000);
    expect(parseRetryAfter("nonsense")).toBeNull();
  });
});

describe("optimistic overlay", () => {
  it("applies pending creates, updates and deletes", () => {
    const rows = [
      { id: "a", title: "A", version: 1 },
      { id: "b", title: "B", version: 1 },
    ];
    const ms: Mutation[] = [
      { ...base, entityId: "a", op: "update", payload: { title: "A2" } },
      { ...base, entityId: "b", op: "delete", payload: {} },
      { ...base, entityId: "c", op: "create", payload: { title: "C" } },
      { ...base, entity: "event", entityId: "a", op: "delete", payload: {} },
    ];
    const out = applyPendingMutations(rows, ms, "task");
    expect(out.map((r) => [r.id, r.title, r._pending ?? false])).toEqual([
      ["a", "A2", true],
      ["c", "C", true],
    ]);
  });
});

describe("sync status", () => {
  const summary: QueueSummary = {
    pending: 0, inFlight: 0, conflicts: 0, failed: 0, nextAttemptAt: null, lastSyncedAt: null, lastError: null, draining: false,
  };
  it("prioritises conflicts, then failures, then offline", () => {
    expect(deriveSyncStatus({ ...summary, conflicts: 1, failed: 1 }, false).state).toBe("conflict");
    expect(deriveSyncStatus({ ...summary, failed: 1 }, false).state).toBe("error");
    expect(deriveSyncStatus({ ...summary, pending: 2 }, false)).toMatchObject({ state: "offline", pendingCount: 2 });
    expect(deriveSyncStatus({ ...summary, pending: 2 }, true).state).toBe("pending");
    expect(deriveSyncStatus({ ...summary, draining: true }, true).state).toBe("syncing");
    expect(deriveSyncStatus(summary, true).state).toBe("synced");
  });
});

describe("cache sync", async () => {
  const { MemoryCacheStore } = await import("../memoryStore");
  const { applyResultToCache } = await import("../cacheSync");
  it("upserts accepted creates/updates and removes deletes", async () => {
    const cache = new MemoryCacheStore();
    await cache.set("u", "tasks", [{ id: "x", title: "Old", version: 1 }], 10);
    await applyResultToCache(cache, { ...base, op: "create", entityId: "t1", payload: { title: "New" } }, { kind: "ok", version: 1, row: null });
    await applyResultToCache(cache, { ...base, op: "update", entityId: "x", payload: { title: "Edited" } }, { kind: "ok", version: 2, row: null });
    let entry = await cache.get<{ id: string; title: string; version: number }[]>("u", "subtasks");
    expect(entry).toBeNull();
    entry = await cache.get<{ id: string; title: string; version: number }[]>("u", "tasks");
    expect(entry!.value).toEqual([
      { id: "x", title: "Edited", version: 2 },
      { id: "t1", title: "New", version: 1 },
    ]);
    expect(entry!.updatedAt).toBe(10);
    await applyResultToCache(cache, { ...base, op: "delete", entityId: "x", payload: {} }, { kind: "ok", version: null });
    await applyResultToCache(cache, { ...base, op: "update", entityId: "t1", payload: { title: "ignored" } }, { kind: "conflict", serverVersion: 9, serverRow: null });
    entry = await cache.get("u", "tasks");
    expect(entry!.value).toEqual([{ id: "t1", title: "New", version: 1 }]);
  });
});

describe("cache sync for the tasks snapshot", async () => {
  const { MemoryCacheStore } = await import("../memoryStore");
  const { applyResultToCache } = await import("../cacheSync");
  it("moves a completed task from active to completed", async () => {
    const cache = new MemoryCacheStore();
    await cache.set("u", "tasks", { active: [{ id: "a", status: "todo", version: 1 }], completed: [] }, 5);
    const key = await applyResultToCache(
      cache,
      { ...base, op: "update", entityId: "a", payload: { status: "completed" } },
      { kind: "ok", version: 2, row: { id: "a", status: "completed", version: 2 } },
    );
    expect(key).toBe("tasks");
    const entry = await cache.get<{ active: unknown[]; completed: unknown[] }>("u", "tasks");
    expect(entry!.value.active).toEqual([]);
    expect(entry!.value.completed).toEqual([{ id: "a", status: "completed", version: 2 }]);
  });
});
