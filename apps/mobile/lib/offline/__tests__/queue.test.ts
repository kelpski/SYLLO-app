import { beforeEach, describe, expect, it, vi } from "vitest";

import { computeBackoff, isVersionConflict } from "../backoff";
import { MemoryQueueStore } from "../memoryStore";
import { MutationQueue } from "../queue";
import type { Mutation, Transport, TransportResult } from "../types";

const USER = "user-1";

function setup(opts: { maxAttempts?: number } = {}) {
  let t = 1_000_000;
  let n = 0;
  const store = new MemoryQueueStore();
  const queue = new MutationQueue({
    store,
    userId: USER,
    generateId: () => `m-${++n}`,
    now: () => t,
    backoff: { baseMs: 1000, maxMs: 60_000, random: () => 1 },
    maxAttempts: opts.maxAttempts ?? 5,
  });
  return {
    store,
    queue,
    advance: (ms: number) => {
      t += ms;
    },
    now: () => t,
  };
}

/** Transport that records calls and answers from a script (default: ok, version+1). */
function scripted(answers: Record<string, TransportResult[]> = {}) {
  const calls: Mutation[] = [];
  const transport: Transport = async (m) => {
    calls.push(m);
    const list = answers[m.id];
    if (list && list.length > 0) return list.shift()!;
    return { kind: "ok", version: (m.baseVersion ?? 0) + 1 };
  };
  return { calls, transport };
}

describe("MutationQueue ordering", () => {
  it("replays mutations in enqueue order", async () => {
    const { queue } = setup();
    await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: { title: "A" } });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "b", op: "create", payload: { title: "B" } });
    await queue.enqueue({ userId: USER, entity: "event", entityId: "c", op: "create", payload: {} });
    const { calls, transport } = scripted();
    const r = await queue.drain(transport);
    expect(calls.map((c) => c.entityId)).toEqual(["a", "b", "c"]);
    expect(r.succeeded).toBe(3);
    expect(await queue.list()).toEqual([]);
  });

  it("holds later mutations for the same row while an earlier one waits for retry, but continues others", async () => {
    const { queue } = setup();
    const m1 = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { title: "1" }, baseVersion: 1 });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { title: "2" }, baseVersion: 1 });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "b", op: "update", payload: { title: "x" }, baseVersion: 4 });
    const { calls, transport } = scripted({ [m1.id]: [{ kind: "retry", error: "500" }] });
    await queue.drain(transport);
    expect(calls.map((c) => `${c.entityId}:${c.payload.title}`)).toEqual(["a:1", "b:x"]);
    const left = await queue.list();
    expect(left.map((m) => m.payload.title)).toEqual(["1", "2"]);
  });

  it("only scopes users' own mutations", async () => {
    const { queue } = setup();
    await expect(
      queue.enqueue({ userId: "someone-else", entity: "task", entityId: "a", op: "create", payload: {} }),
    ).rejects.toThrow();
  });
});

describe("idempotency", () => {
  it("ignores a duplicate enqueue with the same idempotency key", async () => {
    const { queue } = setup();
    await queue.enqueue({ id: "same", userId: USER, entity: "task", entityId: "a", op: "create", payload: { title: "A" } });
    await queue.enqueue({ id: "same", userId: USER, entity: "task", entityId: "a", op: "create", payload: { title: "A2" } });
    const all = await queue.list();
    expect(all).toHaveLength(1);
    expect(all[0]!.payload.title).toBe("A");
  });

  it("reuses the same idempotency key on every retry", async () => {
    const { queue, advance } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    const { calls, transport } = scripted({ [m.id]: [{ kind: "retry", error: "timeout" }, { kind: "retry", error: "timeout" }] });
    await queue.drain(transport);
    advance(10 * 60_000);
    await queue.drain(transport);
    advance(10 * 60_000);
    await queue.drain(transport);
    expect(calls.map((c) => c.id)).toEqual([m.id, m.id, m.id]);
    expect(await queue.list()).toEqual([]);
  });

  it("recovers in-flight mutations after a crash and resends with the same key", async () => {
    const { store } = setup();
    const t = 5;
    await store.add({
      id: "crashed", userId: USER, entity: "task", entityId: "a", op: "create", payload: {}, baseVersion: null,
      status: "in_flight", attempts: 0, nextAttemptAt: 0, lastError: null, lastErrorCode: null, conflict: null,
      createdAt: t, updatedAt: t,
    });
    const queue = new MutationQueue({ store, userId: USER, generateId: () => "x" });
    const { calls, transport } = scripted();
    await queue.drain(transport);
    expect(calls.map((c) => c.id)).toEqual(["crashed"]);
  });
});

describe("conflicts", () => {
  it("marks a conflict for manual resolution instead of discarding", async () => {
    const { queue } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { title: "mine" }, baseVersion: 3 });
    const later = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { done: true }, baseVersion: 3 });
    const { calls, transport } = scripted({
      [m.id]: [{ kind: "conflict", serverVersion: 5, serverRow: { id: "a", title: "theirs", version: 5 } }],
    });
    const r = await queue.drain(transport);
    expect(r.conflicts).toBe(1);
    expect(calls).toHaveLength(1); // later change for the same row is held back
    const [first, second] = await queue.list();
    expect(first!.status).toBe("conflict");
    expect(first!.conflict).toMatchObject({ serverVersion: 5, serverRow: { title: "theirs" } });
    expect(second!.id).toBe(later.id);
    expect(second!.status).toBe("pending");
    expect(queue.getSummary().conflicts).toBe(1);
  });

  it("keep_local rebases onto the server version and resends", async () => {
    const { queue } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { title: "mine" }, baseVersion: 3 });
    const { calls, transport } = scripted({ [m.id]: [{ kind: "conflict", serverVersion: 5, serverRow: null }] });
    await queue.drain(transport);
    await queue.resolveConflict(m.id, "keep_local");
    await queue.drain(transport);
    expect(calls.map((c) => c.baseVersion)).toEqual([3, 5]);
    expect(await queue.list()).toEqual([]);
  });

  it("keep_server drops only the chosen change", async () => {
    const { queue } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "update", payload: { title: "mine" }, baseVersion: 3 });
    const { transport } = scripted({ [m.id]: [{ kind: "conflict", serverVersion: 5, serverRow: null }] });
    await queue.drain(transport);
    await queue.resolveConflict(m.id, "keep_server");
    expect(await queue.list()).toEqual([]);
  });

  it("propagates the new server version to later changes of the same row (no false conflicts)", async () => {
    const { queue } = setup();
    await queue.enqueue({ userId: USER, entity: "task", entityId: "new", op: "create", payload: { title: "t" } });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "new", op: "update", payload: { title: "t2" } });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "old", op: "update", payload: { a: 1 }, baseVersion: 7 });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "old", op: "update", payload: { a: 2 }, baseVersion: 7 });
    const { calls, transport } = scripted();
    await queue.drain(transport);
    expect(calls.map((c) => `${c.entityId}@${c.baseVersion}`)).toEqual(["new@null", "new@1", "old@7", "old@8"]);
  });

  it("detects conflicts only when the server version moved past the base version", () => {
    expect(isVersionConflict(3, 4)).toBe(true);
    expect(isVersionConflict(3, 3)).toBe(false);
    expect(isVersionConflict(null, 9)).toBe(false);
  });
});

describe("retry and backoff", () => {
  it("schedules retries with exponential backoff and does not send before nextAttemptAt", async () => {
    const { queue, advance, now } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    const { calls, transport } = scripted({ [m.id]: [{ kind: "retry", error: "e" }, { kind: "retry", error: "e" }] });
    await queue.drain(transport);
    const first = (await queue.list())[0]!;
    expect(first.attempts).toBe(1);
    expect(first.nextAttemptAt).toBe(now() + 1000);
    await queue.drain(transport); // too early
    expect(calls).toHaveLength(1);
    advance(1000);
    await queue.drain(transport);
    const second = (await queue.list())[0]!;
    expect(second.attempts).toBe(2);
    expect(second.nextAttemptAt).toBe(now() + 2000);
  });

  it("honours Retry-After when longer than the backoff", async () => {
    const { queue, now } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    const { transport } = scripted({ [m.id]: [{ kind: "retry", error: "429", retryAfterMs: 30_000, global: true }] });
    const r = await queue.drain(transport);
    expect(r.stoppedBy).toBe("server");
    expect((await queue.list())[0]!.nextAttemptAt).toBe(now() + 30_000);
  });

  it("stops the drain while offline without counting an attempt", async () => {
    const { queue } = setup();
    const a = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    await queue.enqueue({ userId: USER, entity: "task", entityId: "b", op: "create", payload: {} });
    const { calls, transport } = scripted({ [a.id]: [{ kind: "offline" }] });
    const r = await queue.drain(transport);
    expect(r.stoppedBy).toBe("offline");
    expect(calls).toHaveLength(1);
    const left = await queue.list();
    expect(left).toHaveLength(2);
    expect(left[0]!.attempts).toBe(0);
    expect(left[0]!.status).toBe("pending");
  });

  it("parks a mutation as failed after max attempts (never silently dropped) and can be retried", async () => {
    const { queue, advance } = setup({ maxAttempts: 2 });
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    const { transport } = scripted({ [m.id]: [{ kind: "retry", error: "e" }, { kind: "retry", error: "boom" }] });
    await queue.drain(transport);
    advance(60_000);
    await queue.drain(transport);
    const [failed] = await queue.list();
    expect(failed!.status).toBe("failed");
    expect(failed!.lastError).toBe("boom");
    await queue.retry(m.id);
    await queue.drain(transport);
    expect(await queue.list()).toEqual([]);
  });

  it("marks validation errors failed immediately", async () => {
    const { queue } = setup();
    const m = await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    const { transport } = scripted({ [m.id]: [{ kind: "fatal", error: "Title is required", code: "validation_failed" }] });
    await queue.drain(transport);
    expect((await queue.list())[0]).toMatchObject({ status: "failed", lastErrorCode: "validation_failed" });
  });

  it("treats a thrown transport error as retryable", async () => {
    const { queue } = setup();
    await queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    await queue.drain(async () => {
      throw new Error("socket hang up");
    });
    expect((await queue.list())[0]).toMatchObject({ status: "pending", attempts: 1, lastError: "socket hang up" });
  });

  it("computeBackoff grows exponentially and is capped", () => {
    const max = { baseMs: 1000, maxMs: 8000, random: () => 1 };
    expect([1, 2, 3, 4, 5, 9].map((a) => computeBackoff(a, max))).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
    expect(computeBackoff(3, { baseMs: 1000, random: () => 0 })).toBe(2000);
  });
});

describe("undo and observation", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("cancels an unsent mutation (undo)", async () => {
    const m = await ctx.queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    expect(await ctx.queue.cancel(m.id)).toBe(true);
    expect(await ctx.queue.list()).toEqual([]);
  });

  it("refuses to cancel once an attempt was made", async () => {
    const m = await ctx.queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    await ctx.queue.drain(async () => ({ kind: "retry", error: "e" }));
    expect(await ctx.queue.cancel(m.id)).toBe(false);
  });

  it("notifies subscribers and shares a single in-progress drain", async () => {
    const listener = vi.fn();
    ctx.queue.subscribe(listener);
    await ctx.queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    expect(ctx.queue.getSummary().pending).toBe(1);
    const { calls, transport } = scripted();
    const [r1, r2] = await Promise.all([ctx.queue.drain(transport), ctx.queue.drain(transport)]);
    expect(r1).toBe(r2);
    expect(calls).toHaveLength(1);
    expect(ctx.queue.getSummary()).toMatchObject({ pending: 0, draining: false, lastSyncedAt: ctx.now() });
    expect(listener).toHaveBeenCalled();
  });

  it("picks up mutations enqueued during a drain", async () => {
    let enqueued = false;
    const calls: string[] = [];
    await ctx.queue.enqueue({ userId: USER, entity: "task", entityId: "a", op: "create", payload: {} });
    await ctx.queue.drain(async (m) => {
      calls.push(m.entityId);
      if (!enqueued) {
        enqueued = true;
        await ctx.queue.enqueue({ userId: USER, entity: "task", entityId: "b", op: "create", payload: {} });
      }
      return { kind: "ok", version: 1 };
    });
    expect(calls).toEqual(["a", "b"]);
  });
});
