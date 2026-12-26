/**
 * Persistent, ordered mutation queue with idempotency keys, per-entity ordering, exponential
 * backoff and version-based conflict detection.
 *
 * Pure TypeScript: storage (`QueueStore`), network (`Transport`), clock and id generation are
 * injected, so the replay rules are fully unit-tested (see `__tests__/queue.test.ts`).
 *
 * Replay rules
 * 1. Mutations are sent strictly in `seq` (enqueue) order.
 * 2. Ordering is preserved *per entity*: while an earlier mutation for the same row is waiting
 *    (backoff), in conflict, or failed, later mutations for that row are not sent. Unrelated
 *    rows keep syncing.
 * 3. Every send carries the mutation `id` as the idempotency key; retries reuse it, so a request
 *    that reached the server before the connection dropped is not applied twice.
 * 4. After a successful write the server's new `version` is propagated to later queued
 *    mutations of the same row that were based on the old version (they were made on top of
 *    this change locally, so they must not be reported as conflicts).
 * 5. A conflict (`server version > baseVersion`) is never resolved automatically and nothing is
 *    discarded silently — the user chooses "keep mine" or "keep server".
 */
import { computeBackoff, type BackoffOptions } from "./backoff";
import type {
  Mutation,
  NewMutation,
  QueueStore,
  QueueSummary,
  Transport,
  TransportResult,
} from "./types";
import { errorMessage } from "@syllo/utils";

export interface MutationQueueOptions {
  store: QueueStore;
  userId: string;
  generateId: () => string;
  now?: () => number;
  backoff?: BackoffOptions;
  /** Retryable failures before a mutation is parked as `failed`. */
  maxAttempts?: number;
}

export interface DrainResult {
  sent: number;
  succeeded: number;
  conflicts: number;
  failed: number;
  /** Why the drain stopped early, if it did. */
  stoppedBy: "offline" | "auth" | "server" | null;
}

type Listener = () => void;

const entityKey = (m: Pick<Mutation, "entity" | "entityId">) => `${m.entity}:${m.entityId}`;

export class MutationQueue {
  private readonly store: QueueStore;
  private readonly userId: string;
  private readonly generateId: () => string;
  private readonly now: () => number;
  private readonly backoffOpts: BackoffOptions;
  private readonly maxAttempts: number;

  private listeners = new Set<Listener>();
  private summary: QueueSummary = {
    pending: 0,
    inFlight: 0,
    conflicts: 0,
    failed: 0,
    nextAttemptAt: null,
    lastSyncedAt: null,
    lastError: null,
    draining: false,
  };
  private drainPromise: Promise<DrainResult> | null = null;
  private dirty = false;
  private initialized: Promise<void> | null = null;

  constructor(opts: MutationQueueOptions) {
    this.store = opts.store;
    this.userId = opts.userId;
    this.generateId = opts.generateId;
    this.now = opts.now ?? Date.now;
    this.backoffOpts = opts.backoff ?? {};
    this.maxAttempts = opts.maxAttempts ?? 10;
  }

  /** Crash recovery + initial summary. Safe to call repeatedly. */
  init(): Promise<void> {
    this.initialized ??= (async () => {
      await this.store.resetInFlight(this.userId);
      await this.refreshSummary();
    })();
    return this.initialized;
  }

  // ── observation ────────────────────────────────────────────────────────────

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSummary = (): QueueSummary => this.summary;

  private setSummary(patch: Partial<QueueSummary>) {
    const next = { ...this.summary, ...patch };
    const changed = (Object.keys(next) as (keyof QueueSummary)[]).some((k) => next[k] !== this.summary[k]);
    if (!changed) return;
    this.summary = next;
    for (const l of this.listeners) l();
  }

  private async refreshSummary(extra: Partial<QueueSummary> = {}) {
    const all = await this.store.list(this.userId);
    let pending = 0;
    let inFlight = 0;
    let conflicts = 0;
    let failed = 0;
    let nextAttemptAt: number | null = null;
    for (const m of all) {
      if (m.status === "pending") {
        pending++;
        if (m.nextAttemptAt > this.now() && (nextAttemptAt === null || m.nextAttemptAt < nextAttemptAt)) {
          nextAttemptAt = m.nextAttemptAt;
        }
      } else if (m.status === "in_flight") inFlight++;
      else if (m.status === "conflict") conflicts++;
      else failed++;
    }
    this.setSummary({ pending, inFlight, conflicts, failed, nextAttemptAt, ...extra });
  }

  // ── commands ───────────────────────────────────────────────────────────────

  async list(): Promise<Mutation[]> {
    return this.store.list(this.userId);
  }

  /**
   * Adds a mutation. Re-enqueueing an existing idempotency key is a no-op that returns the
   * stored mutation (e.g. a double-tapped "Save").
   */
  async enqueue(input: NewMutation): Promise<Mutation> {
    if (input.userId !== this.userId) throw new Error("Mutation belongs to a different user.");
    const t = this.now();
    const m = await this.store.add({
      id: input.id ?? this.generateId(),
      userId: input.userId,
      entity: input.entity,
      entityId: input.entityId,
      op: input.op,
      payload: input.payload,
      baseVersion: input.baseVersion ?? null,
      status: "pending",
      attempts: 0,
      nextAttemptAt: 0,
      lastError: null,
      lastErrorCode: null,
      conflict: null,
      createdAt: t,
      updatedAt: t,
    });
    this.dirty = true;
    await this.refreshSummary();
    return m;
  }

  /** Undo support: removes a mutation that has not been sent yet. Returns false if too late. */
  async cancel(id: string): Promise<boolean> {
    const m = await this.store.get(id);
    if (!m || m.status !== "pending" || m.attempts > 0) return false;
    await this.store.remove(id);
    await this.refreshSummary();
    return true;
  }

  /**
   * Conflict resolution chosen by the user.
   * - `keep_local`: re-send the local change on top of the server version (overwrites server).
   * - `keep_server`: drop this local change. Later local changes to the same row stay queued and
   *   will surface their own conflict if they also predate the server version.
   */
  async resolveConflict(id: string, choice: "keep_local" | "keep_server"): Promise<void> {
    const m = await this.store.get(id);
    if (!m || m.status !== "conflict" || !m.conflict) return;
    if (choice === "keep_server") {
      await this.store.remove(id);
    } else {
      await this.store.update(id, {
        status: "pending",
        baseVersion: m.conflict.serverVersion,
        conflict: null,
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
        lastErrorCode: null,
        updatedAt: this.now(),
      });
    }
    this.dirty = true;
    await this.refreshSummary();
  }

  /** Re-queue a `failed` mutation (user tapped "Try again"). */
  async retry(id: string): Promise<void> {
    const m = await this.store.get(id);
    if (!m || m.status !== "failed") return;
    await this.store.update(id, { status: "pending", attempts: 0, nextAttemptAt: 0, updatedAt: this.now() });
    this.dirty = true;
    await this.refreshSummary();
  }

  /** Explicit user discard of a failed/conflicted change. */
  async discard(id: string): Promise<void> {
    const m = await this.store.get(id);
    if (!m || m.status === "in_flight") return;
    await this.store.remove(id);
    await this.refreshSummary();
  }

  // ── replay ─────────────────────────────────────────────────────────────────

  /** Sends due mutations in order. Concurrent calls share one in-progress drain. */
  drain(transport: Transport): Promise<DrainResult> {
    if (this.drainPromise) {
      this.dirty = true;
      return this.drainPromise;
    }
    this.drainPromise = (async () => {
      await this.init();
      this.setSummary({ draining: true });
      const total: DrainResult = { sent: 0, succeeded: 0, conflicts: 0, failed: 0, stoppedBy: null };
      try {
        do {
          this.dirty = false;
          const r = await this.drainOnce(transport);
          total.sent += r.sent;
          total.succeeded += r.succeeded;
          total.conflicts += r.conflicts;
          total.failed += r.failed;
          total.stoppedBy = r.stoppedBy;
          if (r.stoppedBy) break;
        } while (this.dirty);
        return total;
      } finally {
        this.drainPromise = null;
        await this.refreshSummary({
          draining: false,
          ...(total.succeeded > 0 ? { lastSyncedAt: this.now() } : {}),
          ...(total.stoppedBy === null && total.failed === 0 ? { lastError: null } : {}),
        });
      }
    })();
    return this.drainPromise;
  }

  private async drainOnce(transport: Transport): Promise<DrainResult> {
    const result: DrainResult = { sent: 0, succeeded: 0, conflicts: 0, failed: 0, stoppedBy: null };
    const blocked = new Set<string>();
    const all = await this.store.list(this.userId);

    for (const snapshot of all) {
      const key = entityKey(snapshot);
      if (blocked.has(key)) continue;

      // Re-read: earlier iterations may have rebased this mutation's baseVersion.
      const m = await this.store.get(snapshot.id);
      if (!m) continue;
      if (m.status === "conflict" || m.status === "failed" || m.status === "in_flight") {
        blocked.add(key);
        continue;
      }
      if (m.nextAttemptAt > this.now()) {
        blocked.add(key);
        continue;
      }

      await this.store.update(m.id, { status: "in_flight", updatedAt: this.now() });
      let outcome: TransportResult;
      try {
        outcome = await transport({ ...m, status: "in_flight" });
      } catch (e) {
        outcome = { kind: "retry", error: errorMessage(e) };
      }
      result.sent++;

      switch (outcome.kind) {
        case "ok": {
          await this.store.remove(m.id);
          await this.propagateVersion(m, outcome.version, all);
          result.succeeded++;
          break;
        }
        case "conflict": {
          await this.store.update(m.id, {
            status: "conflict",
            conflict: { serverVersion: outcome.serverVersion, serverRow: outcome.serverRow, detectedAt: this.now() },
            lastError: "This item was changed on another device.",
            lastErrorCode: "conflict",
            updatedAt: this.now(),
          });
          blocked.add(key);
          result.conflicts++;
          break;
        }
        case "fatal": {
          await this.store.update(m.id, {
            status: "failed",
            lastError: outcome.error,
            lastErrorCode: outcome.code ?? "fatal",
            updatedAt: this.now(),
          });
          blocked.add(key);
          result.failed++;
          this.setSummary({ lastError: outcome.error });
          break;
        }
        case "retry": {
          const attempts = m.attempts + 1;
          const exhausted = attempts >= this.maxAttempts;
          const delay = Math.max(computeBackoff(attempts, this.backoffOpts), outcome.retryAfterMs ?? 0);
          await this.store.update(m.id, {
            status: exhausted ? "failed" : "pending",
            attempts,
            nextAttemptAt: exhausted ? 0 : this.now() + delay,
            lastError: outcome.error,
            lastErrorCode: outcome.code ?? "retry",
            updatedAt: this.now(),
          });
          this.setSummary({ lastError: outcome.error });
          blocked.add(key);
          if (exhausted) result.failed++;
          if (outcome.global) {
            result.stoppedBy = "server";
            return result;
          }
          break;
        }
        case "offline":
        case "auth": {
          // Not the mutation's fault: no attempt counted, stop the whole drain.
          await this.store.update(m.id, { status: "pending", updatedAt: this.now() });
          result.stoppedBy = outcome.kind;
          return result;
        }
      }
    }
    return result;
  }

  /** Rule 4: rebase later same-row mutations onto the version the server just returned. */
  private async propagateVersion(done: Mutation, newVersion: number | null, all: Mutation[]) {
    if (newVersion == null) return;
    const key = entityKey(done);
    for (const later of all) {
      if (later.seq <= done.seq || entityKey(later) !== key) continue;
      const current = await this.store.get(later.id);
      if (!current || current.status !== "pending") continue;
      if (current.baseVersion === done.baseVersion) {
        await this.store.update(current.id, { baseVersion: newVersion });
      }
    }
  }
}
