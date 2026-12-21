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

export function useLocalTasks() {
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const [tasks, setTasks] = useState<LocalTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [cachedAt, setCachedAt] = useState<number | null>(null);

  const reload = useCallback(async () => {
    if (!engine) {
      setTasks([]);
      setLoading(false);
      return;
    }
    const [entry, mutations] = await Promise.all([
      engine.cache.get<LocalTask[]>(engine.userId, cacheKeys.tasks),
      engine.queue.list(),
    ]);
    const merged = applyPendingMutations(entry?.value ?? [], mutations, "task") as LocalTask[];
    setTasks(sortTasks(merged.filter((t) => t.status !== "archived")));
    setCachedAt(entry?.updatedAt ?? null);
    setLoading(false);
  }, [engine]);

  // Re-read whenever the queue changes (enqueue, undo, sync success).
  useEffect(() => {
    void reload();
  }, [reload, status.pendingCount, status.conflictCount, status.failedCount, status.lastSyncedAt]);

  return { tasks, loading, cachedAt, reload };
}
