/**
 * Offline-first data layer — shared types.
 *
 * TODO(stage2): `EntityType` and row shapes should come from `@syllo/types` / `@syllo/database`
 *               (every synced table carries `id uuid`, `user_id`, `version int`, `updated_at`).
 */
export const ENTITY_TYPES = [
  "task",
  "subtask",
  "event",
  "study_session",
  "subject",
  "grade",
  "flashcard",
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export type MutationOp = "create" | "update" | "delete";

/**
 * - `pending`   waiting to be sent (possibly scheduled for a later retry via `nextAttemptAt`)
 * - `in_flight` currently being sent (reset to `pending` on app start, the idempotency key makes
 *               a resend safe)
 * - `conflict`  the server row changed since `baseVersion`; needs a user decision
 * - `failed`    rejected permanently (validation, permissions) or retries exhausted; kept so the
 *               user can retry or discard — never silently dropped
 */
export type MutationStatus = "pending" | "in_flight" | "conflict" | "failed";

export type Row = Record<string, unknown>;

export interface ConflictInfo {
  serverVersion: number;
  serverRow: Row | null;
  detectedAt: number;
}

export interface Mutation {
  /** Idempotency key (UUID v4). Sent as `Idempotency-Key`; reused on every retry. */
  id: string;
  /** Monotonic enqueue order (assigned by the store). Replay is in `seq` order. */
  seq: number;
  userId: string;
  entity: EntityType;
  /** Client-generated UUID for creates, so later mutations can reference the row offline. */
  entityId: string;
  op: MutationOp;
  payload: Row;
  /** Row `version` the change was made against (`null` for creates). */
  baseVersion: number | null;
  status: MutationStatus;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  lastErrorCode: string | null;
  conflict: ConflictInfo | null;
  createdAt: number;
  updatedAt: number;
}

export type NewMutation = Pick<Mutation, "userId" | "entity" | "entityId" | "op" | "payload"> & {
  id?: string;
  baseVersion?: number | null;
};

/** Outcome of sending one mutation to the server. */
export type TransportResult =
  | { kind: "ok"; version: number | null; row?: Row | null }
  | { kind: "conflict"; serverVersion: number; serverRow: Row | null }
  /** Transient failure. `global: true` (server down / rate limited) pauses the whole drain. */
  | { kind: "retry"; error: string; code?: string; retryAfterMs?: number | null; global?: boolean }
  /** No connectivity: stop draining without counting an attempt. */
  | { kind: "offline" }
  /** Signed out / token rejected: stop draining without counting an attempt. */
  | { kind: "auth" }
  | { kind: "fatal"; error: string; code?: string };

export type Transport = (mutation: Mutation) => Promise<TransportResult>;

export interface QueueStore {
  /** Inserts a mutation, assigning `seq`. If a mutation with the same `id` exists, returns it unchanged. */
  add(m: Omit<Mutation, "seq">): Promise<Mutation>;
  /** All mutations for a user ordered by `seq` ascending. */
  list(userId: string): Promise<Mutation[]>;
  get(id: string): Promise<Mutation | null>;
  update(id: string, patch: Partial<Omit<Mutation, "id" | "seq">>): Promise<void>;
  remove(id: string): Promise<void>;
  /** Crash recovery: `in_flight` → `pending`. */
  resetInFlight(userId: string): Promise<void>;
  clearUser(userId: string): Promise<void>;
}

export interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

export interface CacheStore {
  get<T>(userId: string, key: string): Promise<CacheEntry<T> | null>;
  set<T>(userId: string, key: string, value: T, updatedAt?: number): Promise<void>;
  remove(userId: string, key: string): Promise<void>;
  clearUser(userId: string): Promise<void>;
}

export interface QueueSummary {
  pending: number;
  inFlight: number;
  conflicts: number;
  failed: number;
  /** Earliest scheduled retry among pending mutations (epoch ms) or null. */
  nextAttemptAt: number | null;
  lastSyncedAt: number | null;
  lastError: string | null;
  draining: boolean;
}
