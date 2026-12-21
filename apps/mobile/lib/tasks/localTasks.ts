/**
 * Locally known tasks = cached server snapshot + pending offline mutations (optimistic).
 * TODO(stage2): row type from `@syllo/types` (TaskRow) and a server fetch
 * (Supabase `tasks` select or `GET /api/v1/tasks`) that refreshes `cacheKeys.tasks`.
 */
import type { PriorityLevel, TaskStatus, TaskType } from "@syllo/types";
import { useCallback, useEffect, useState } from "react";

import { applyPendingMutations } from "../offline/overlay";
import { cacheKeys } from "../offline/cacheKeys";
import { useSyncEngine, useSyncStatus } from "../offline/OfflineProvider";
import type { SyncEngine } from "../offline/syncEngine";

export interface LocalTask {
  id: string;
  title: string;
  task_type: TaskType;
  status: TaskStatus;
  due_date: string | null;
  priority_level?: PriorityLevel | null;
  subject_id?: string | null;
  version?: number;
  _pending?: boolean;
  _conflict?: boolean;
}

export function sortTasks(tasks: LocalTask[]): LocalTask[] {
  return [...tasks].sort((a, b) => {
    if ((a.status === "completed") !== (b.status === "completed")) return a.status === "completed" ? 1 : -1;
    if (a.due_date !== b.due_date) {
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date < b.due_date ? -1 : 1;
    }
    return a.title.localeCompare(b.title);
  });
}

async function loadTasks(engine: SyncEngine | null): Promise<{ tasks: LocalTask[]; cachedAt: number | null }> {
  if (!engine) return { tasks: [], cachedAt: null };
  const [entry, mutations] = await Promise.all([
    engine.cache.get<LocalTask[]>(engine.userId, cacheKeys.tasks),
    engine.queue.list(),
  ]);
  const merged = applyPendingMutations(entry?.value ?? [], mutations, "task") as LocalTask[];
  return { tasks: sortTasks(merged.filter((t) => t.status !== "archived")), cachedAt: entry?.updatedAt ?? null };
}

export function useLocalTasks() {
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const [state, setState] = useState<{ tasks: LocalTask[]; cachedAt: number | null; loading: boolean }>({
    tasks: [],
    cachedAt: null,
    loading: true,
  });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  // Re-read whenever the queue changes (enqueue, undo, sync success) or on pull-to-refresh.
  useEffect(() => {
    let alive = true;
    void loadTasks(engine).then((r) => {
      if (alive) setState({ ...r, loading: false });
    });
    return () => {
      alive = false;
    };
  }, [engine, nonce, status.pendingCount, status.conflictCount, status.failedCount, status.lastSyncedAt]);

  return { ...state, reload };
}
