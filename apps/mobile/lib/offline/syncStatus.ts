import type { QueueSummary } from "./types";

export type SyncState = "offline" | "syncing" | "conflict" | "error" | "pending" | "synced";

export interface SyncStatus {
  state: SyncState;
  online: boolean;
  pendingCount: number;
  conflictCount: number;
  failedCount: number;
  lastSyncedAt: number | null;
  nextRetryAt: number | null;
  lastError: string | null;
}

/** Single, prioritised status for the sync indicator. Conflicts/failures need the user most. */
export function deriveSyncStatus(summary: QueueSummary, online: boolean): SyncStatus {
  const pendingCount = summary.pending + summary.inFlight;
  let state: SyncState;
  if (summary.conflicts > 0) state = "conflict";
  else if (summary.failed > 0) state = "error";
  else if (!online) state = "offline";
  else if (summary.draining || summary.inFlight > 0) state = "syncing";
  else if (pendingCount > 0) state = "pending";
  else state = "synced";
  return {
    state,
    online,
    pendingCount,
    conflictCount: summary.conflicts,
    failedCount: summary.failed,
    lastSyncedAt: summary.lastSyncedAt,
    nextRetryAt: summary.nextAttemptAt,
    lastError: summary.lastError,
  };
}
