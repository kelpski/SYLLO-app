/**
 * Replays queued mutations DIRECTLY through `@syllo/database` repositories (RLS-protected),
 * replacing the stage-1 REST assumption.
 *
 *  create → insert with the mutation id as `idempotency_key` (tasks) / client UUID primary key
 *  update → optimistic concurrency: `expectedVersion = baseVersion`; `stale_version` → conflict
 *           carrying the current server row so the student can choose
 *  delete → soft delete (tasks, sessions, events) or hard delete (subtasks)
 *
 * The repository calls are injected (`RepoAdapter`) so the mapping is unit-tested without a
 * database (see __tests__/repoTransport.test.ts).
 */
import { isRepositoryError, type RepositoryError } from "@syllo/database";

import type { Mutation, Row, Transport, TransportResult } from "./types";
import { errorMessage } from "@syllo/utils";

export interface RepoAdapter {
  create(entity: Mutation["entity"], id: string, payload: Row, idempotencyKey: string): Promise<Row>;
  update(entity: Mutation["entity"], id: string, patch: Row, expectedVersion: number | undefined): Promise<Row>;
  remove(entity: Mutation["entity"], id: string): Promise<void>;
  /** Current server row (for conflict details); null when gone. */
  get(entity: Mutation["entity"], id: string): Promise<Row | null>;
}

export interface RepoTransportDeps {
  repos: RepoAdapter;
  isOnline: () => Promise<boolean>;
}

const version = (row: Row | null | undefined): number | null =>
  row && typeof row.version === "number" ? row.version : null;

async function mapError(m: Mutation, e: unknown, deps: RepoTransportDeps): Promise<TransportResult> {
  if (!isRepositoryError(e)) {
    const message = errorMessage(e);
    if (!(await deps.isOnline())) return { kind: "offline" };
    return { kind: "retry", error: message };
  }
  const err = e as RepositoryError;
  switch (err.code) {
    case "stale_version": {
      const current = await deps.repos.get(m.entity, m.entityId).catch(() => null);
      if (!current) return { kind: "fatal", error: "This item was deleted on another device.", code: "not_found" };
      return { kind: "conflict", serverVersion: version(current) ?? (m.baseVersion ?? 0) + 1, serverRow: current };
    }
    case "network":
      return (await deps.isOnline())
        ? { kind: "retry", error: err.message, code: "network", global: true }
        : { kind: "offline" };
    case "unauthenticated":
      return { kind: "auth" };
    case "not_found":
      return m.op === "delete" ? { kind: "ok", version: null } : { kind: "fatal", error: err.message, code: err.code };
    case "conflict":
      // Unique violation on create = already applied by an earlier attempt (idempotent replay).
      if (m.op === "create") {
        const existing = await deps.repos.get(m.entity, m.entityId).catch(() => null);
        if (existing) return { kind: "ok", version: version(existing), row: existing };
      }
      return { kind: "fatal", error: err.message, code: err.code };
    case "validation":
    case "invalid_reference":
    case "forbidden":
      return { kind: "fatal", error: err.message, code: err.code };
    default:
      return { kind: "retry", error: err.message, code: err.code };
  }
}

export function createRepoTransport(deps: RepoTransportDeps): Transport {
  return async (m) => {
    try {
      switch (m.op) {
        case "create": {
          const row = await deps.repos.create(m.entity, m.entityId, m.payload, m.id);
          return { kind: "ok", version: version(row), row };
        }
        case "update": {
          const row = await deps.repos.update(m.entity, m.entityId, m.payload, m.baseVersion ?? undefined);
          return { kind: "ok", version: version(row), row };
        }
        case "delete":
          await deps.repos.remove(m.entity, m.entityId);
          return { kind: "ok", version: null };
      }
    } catch (e) {
      return mapError(m, e, deps);
    }
  };
}
