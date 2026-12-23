/**
 * Keeps cached snapshots consistent with mutations the server has accepted, so a synced row
 * doesn't flicker back to its old value between "removed from the queue" and the next refetch.
 * Pure (cache store injected) — unit tested.
 */
import type { CacheStore, EntityType, Mutation, Row, TransportResult } from "./types";

/** Entities whose snapshot lives under a single cache key. */
export const LIST_CACHE_KEY: Partial<Record<EntityType, string>> = {
  task: "tasks",
  subtask: "subtasks",
  subject: "subjects",
};

/** Query prefixes to refetch after a write to each entity. */
export const INVALIDATES: Record<EntityType, string[]> = {
  task: ["tasks"],
  subtask: ["subtasks", "tasks"],
  event: ["events"],
  study_session: ["sessions", "tasks"],
  subject: ["subjects"],
  grade: ["grades"],
  flashcard: [],
};

function upsert(rows: Row[], m: Mutation, result: Extract<TransportResult, { kind: "ok" }>): Row[] {
  const idx = rows.findIndex((r) => r.id === m.entityId);
  if (m.op === "delete") return idx >= 0 ? rows.filter((_, i) => i !== idx) : rows;
  const prev = idx >= 0 ? rows[idx] : undefined;
  const merged: Row = {
    ...(prev ?? {}),
    ...m.payload,
    ...(result.row ?? {}),
    id: m.entityId,
    ...(result.version != null ? { version: result.version } : {}),
  };
  delete merged._lockEditedFields;
  return idx >= 0 ? rows.map((r, i) => (i === idx ? merged : r)) : [...rows, merged];
}

export async function applyResultToCache(
  cache: CacheStore,
  m: Mutation,
  result: TransportResult,
  now = Date.now(),
): Promise<string | null> {
  if (result.kind !== "ok") return null;
  const key = LIST_CACHE_KEY[m.entity];
  if (!key) return null;
  const entry = await cache.get<Row[] | { active: Row[]; completed: Row[] }>(m.userId, key);
  const value = entry?.value;
  let next: Row[] | { active: Row[]; completed: Row[] };
  if (value && !Array.isArray(value) && "active" in value) {
    // Tasks snapshot: keep the row in the list matching its status.
    const all = upsert([...value.active, ...value.completed], m, result);
    next = {
      active: all.filter((r) => r.status !== "completed"),
      completed: all.filter((r) => r.status === "completed"),
    };
  } else {
    next = upsert(value ?? [], m, result);
  }
  await cache.set(m.userId, key, next, entry?.updatedAt ?? now);
  return key;
}
