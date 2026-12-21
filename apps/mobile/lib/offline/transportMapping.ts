/**
 * Pure mapping between queued mutations and the REST API, and between API errors and queue
 * outcomes. Kept free of RN imports for unit tests.
 *
 * Assumed REST contract (TODO(stage2): confirm with the `/api/v1` implementation in apps/web):
 *   create  POST   /api/v1/<collection>            body: { id, ...payload }
 *   update  PATCH  /api/v1/<collection>/<id>       body: { ...payload, base_version }
 *   delete  DELETE /api/v1/<collection>/<id>?base_version=<n>
 *   header  Idempotency-Key: <mutation.id>
 *   success { data: { ...row, version } }
 *   409     { error: { code: "version_conflict", details: { current: { ...row, version } } } }
 */
import { ApiError } from "../apiErrors";
import { isVersionConflict } from "./backoff";
import type { EntityType, Mutation, Row, TransportResult } from "./types";

export const COLLECTIONS: Record<EntityType, string> = {
  task: "tasks",
  subtask: "subtasks",
  event: "events",
  study_session: "study-sessions",
  subject: "subjects",
  grade: "grades",
  flashcard: "flashcards",
};

export interface HttpRequestSpec {
  method: "POST" | "PATCH" | "DELETE";
  path: string;
  body?: Row;
  query?: Record<string, string | number>;
  idempotencyKey: string;
}

export function requestForMutation(m: Mutation): HttpRequestSpec {
  const base = `/${COLLECTIONS[m.entity]}`;
  switch (m.op) {
    case "create":
      return { method: "POST", path: base, body: { ...m.payload, id: m.entityId }, idempotencyKey: m.id };
    case "update":
      return {
        method: "PATCH",
        path: `${base}/${encodeURIComponent(m.entityId)}`,
        body: { ...m.payload, base_version: m.baseVersion },
        idempotencyKey: m.id,
      };
    case "delete":
      return {
        method: "DELETE",
        path: `${base}/${encodeURIComponent(m.entityId)}`,
        ...(m.baseVersion != null ? { query: { base_version: m.baseVersion } } : {}),
        idempotencyKey: m.id,
      };
  }
}

function readVersion(row: unknown): number | null {
  if (row && typeof row === "object" && "version" in row) {
    const v = (row as { version: unknown }).version;
    return typeof v === "number" ? v : null;
  }
  return null;
}

export function resultFromResponse(body: unknown): TransportResult {
  const row =
    body && typeof body === "object" && "data" in body ? ((body as { data: unknown }).data as Row | null) : null;
  return { kind: "ok", version: readVersion(row), row };
}

export function resultFromError(m: Mutation, e: unknown): TransportResult {
  if (!(e instanceof ApiError)) {
    return { kind: "retry", error: e instanceof Error ? e.message : "Unknown error" };
  }
  switch (e.code) {
    case "offline":
      return { kind: "offline" };
    case "unauthorized":
      return { kind: "auth" };
    case "version_conflict": {
      const current =
        e.details && typeof e.details === "object" && "current" in e.details
          ? ((e.details as { current: unknown }).current as Row | null)
          : null;
      const serverVersion = readVersion(current);
      if (serverVersion != null && !isVersionConflict(m.baseVersion, serverVersion)) {
        // Server reported a conflict that the versions don't support — surface, don't loop.
        return { kind: "fatal", error: e.message, code: e.code };
      }
      return { kind: "conflict", serverVersion: serverVersion ?? (m.baseVersion ?? 0) + 1, serverRow: current };
    }
    case "not_found":
      // Deleting something already gone is success; updating it is a permanent failure.
      return m.op === "delete" ? { kind: "ok", version: null } : { kind: "fatal", error: e.message, code: e.code };
    case "rate_limited":
    case "unavailable":
    case "timeout":
      return { kind: "retry", error: e.message, code: e.code, retryAfterMs: e.retryAfterMs, global: true };
    case "server_error":
    case "unknown":
      return { kind: "retry", error: e.message, code: e.code, retryAfterMs: e.retryAfterMs };
    case "requires_configuration":
      return { kind: "retry", error: e.message, code: e.code, global: true };
    default:
      // validation_failed, forbidden, subscription_required → needs the user
      return { kind: "fatal", error: e.message, code: e.code };
  }
}
