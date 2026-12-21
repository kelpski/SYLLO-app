import { describe, expect, it } from "vitest";

import { ApiError, codeFromStatus, errorFromResponse, parseRetryAfter } from "../../apiErrors";
import { applyPendingMutations } from "../overlay";
import { deriveSyncStatus } from "../syncStatus";
import { requestForMutation, resultFromError, resultFromResponse } from "../transportMapping";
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

describe("transport mapping", () => {
  it("builds REST requests with idempotency keys and base versions", () => {
    expect(requestForMutation({ ...base, op: "create", baseVersion: null })).toEqual({
      method: "POST",
      path: "/tasks",
      body: { title: "New", id: "t1" },
      idempotencyKey: "idem-1",
    });
    expect(requestForMutation(base)).toMatchObject({ method: "PATCH", path: "/tasks/t1", body: { base_version: 2 } });
    expect(requestForMutation({ ...base, op: "delete", entity: "study_session" })).toMatchObject({
      method: "DELETE",
      path: "/study-sessions/t1",
      query: { base_version: 2 },
    });
  });

  it("maps API errors to queue outcomes", () => {
    expect(resultFromError(base, new ApiError("offline", "x"))).toEqual({ kind: "offline" });
    expect(resultFromError(base, new ApiError("unauthorized", "x", 401))).toEqual({ kind: "auth" });
    expect(resultFromError(base, new ApiError("validation_failed", "bad", 422))).toMatchObject({ kind: "fatal" });
    expect(resultFromError(base, new ApiError("rate_limited", "slow", 429, undefined, 5000))).toMatchObject({
      kind: "retry",
      global: true,
      retryAfterMs: 5000,
    });
    expect(resultFromError({ ...base, op: "delete" }, new ApiError("not_found", "gone", 404))).toMatchObject({ kind: "ok" });
  });

  it("turns a 409 with a newer server row into a conflict", () => {
    const e = new ApiError("version_conflict", "changed", 409, { current: { id: "t1", version: 4 } });
    expect(resultFromError(base, e)).toEqual({ kind: "conflict", serverVersion: 4, serverRow: { id: "t1", version: 4 } });
  });

  it("does not report a conflict the versions do not support", () => {
    const e = new ApiError("version_conflict", "?", 409, { current: { id: "t1", version: 2 } });
    expect(resultFromError(base, e)).toMatchObject({ kind: "fatal" });
  });

  it("reads the new version from a success envelope", () => {
    expect(resultFromResponse({ data: { id: "t1", version: 3 } })).toMatchObject({ kind: "ok", version: 3 });
    expect(resultFromResponse(undefined)).toMatchObject({ kind: "ok", version: null });
  });
});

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
    let entry = await cache.get<{ id: string; title: string; version: number }[]>("u", "tasks");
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
