/**
 * Applies not-yet-synced local mutations on top of a cached server snapshot so the UI shows the
 * user's own changes immediately (optimistic UI) while offline.
 */
import type { EntityType, Mutation, Row } from "./types";

export interface OverlayRow extends Row {
  id: string;
  /** True when the row includes local changes the server has not acknowledged yet. */
  _pending?: boolean;
  /** True when a local change to this row is in conflict. */
  _conflict?: boolean;
}

export function applyPendingMutations<T extends { id: string }>(
  rows: readonly T[],
  mutations: readonly Mutation[],
  entity: EntityType,
): (T & { _pending?: boolean; _conflict?: boolean })[] {
  const byId = new Map<string, T & { _pending?: boolean; _conflict?: boolean }>();
  for (const r of rows) byId.set(r.id, { ...r });

  for (const m of mutations) {
    if (m.entity !== entity) continue;
    const conflict = m.status === "conflict";
    const existing = byId.get(m.entityId);
    if (m.op === "create") {
      byId.set(m.entityId, {
        ...(existing ?? {}),
        ...(m.payload as Partial<T>),
        id: m.entityId,
        _pending: true,
        _conflict: conflict,
      } as T & { _pending?: boolean; _conflict?: boolean });
    } else if (m.op === "update") {
      if (!existing) continue; // row unknown locally — nothing to overlay
      byId.set(m.entityId, { ...existing, ...(m.payload as Partial<T>), id: m.entityId, _pending: true, _conflict: conflict || existing._conflict });
    } else if (m.op === "delete") {
      if (m.status === "failed") continue; // delete was rejected — keep showing the row
      byId.delete(m.entityId);
    }
  }
  return [...byId.values()];
}
