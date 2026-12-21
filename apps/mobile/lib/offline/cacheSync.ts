/**
 * Keeps list snapshots in the local cache consistent with mutations the server has accepted,
 * so a synced row doesn't "disappear" between the queue (optimistic) and the next full fetch.
 */
import type { CacheStore, EntityType, Mutation, Row, TransportResult } from "./types";

/** Entities whose list snapshot lives under a single cache key. */
export const LIST_CACHE_KEY: Partial<Record<EntityType, string>> = {
  task: "tasks",
  study_session: "study_sessions",
  subject: "subjects",
};

export async function applyResultToCache(
  cache: CacheStore,
  m: Mutation,
  result: TransportResult,
  now = Date.now(),
): Promise<void> {
  if (result.kind !== "ok") return;
  const key = LIST_CACHE_KEY[m.entity];
  if (!key) return;
  const entry = await cache.get<Row[]>(m.userId, key);
  const rows = entry?.value ?? [];
  const idx = rows.findIndex((r) => r.id === m.entityId);
  let next: Row[];
  if (m.op === "delete") {
    next = idx >= 0 ? rows.filter((_, i) => i !== idx) : rows;
  } else {
    const prev = idx >= 0 ? rows[idx] : undefined;
    const merged: Row = {
      ...(prev ?? {}),
      ...m.payload,
      ...(result.row ?? {}),
      id: m.entityId,
      ...(result.version != null ? { version: result.version } : {}),
    };
    next = idx >= 0 ? rows.map((r, i) => (i === idx ? merged : r)) : [...rows, merged];
  }
  // Keep the snapshot's original fetch time so staleness hints stay honest.
  await cache.set(m.userId, key, next, entry?.updatedAt ?? now);
}
