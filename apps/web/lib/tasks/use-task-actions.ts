"use client";

import {
  archiveTask,
  completeTask,
  duplicateTask,
  restoreTask,
  softDeleteTask,
  unarchiveTask,
  uncompleteTask,
  updateTask,
  type TaskRow,
  type TaskUpdate,
} from "@syllo/database";
import { useToast } from "@syllo/ui";
import { useCallback } from "react";
import { errorKey, useInvalidate } from "../data/queries";
import { useSupabase } from "../data/supabase-browser";
import { useT } from "../i18n/client";

/** Task mutations with toasts, undo and cache invalidation. */
export function useTaskActions() {
  const t = useT();
  const db = useSupabase();
  const { toast } = useToast();
  const invalidate = useInvalidate();
  const refresh = useCallback(() => invalidate("tasks", "task", "task-history", "calendar"), [invalidate]);

  const guard = useCallback(
    async <R,>(fn: () => Promise<R>): Promise<R | undefined> => {
      try {
        const r = await fn();
        await refresh();
        return r;
      } catch (e) {
        toast({ title: t(errorKey(e)), variant: "error" });
        await refresh();
        return undefined;
      }
    },
    [refresh, t, toast],
  );

  const complete = useCallback(
    async (task: TaskRow) => {
      const done = await guard(() => completeTask(db, task.id));
      if (!done) return;
      toast({
        title: t("tasks.toasts.completed", { title: task.title }),
        variant: "success",
        undo: { label: t("common.actions.undo"), onUndo: () => void guard(() => uncompleteTask(db, task.id)) },
      });
    },
    [db, guard, t, toast],
  );

  const reopen = useCallback((task: TaskRow) => guard(() => uncompleteTask(db, task.id)), [db, guard]);

  const archive = useCallback(
    async (task: TaskRow) => {
      const ok = await guard(() => archiveTask(db, task.id));
      if (ok)
        toast({
          title: t("tasks.toasts.archived"),
          undo: { label: t("common.actions.undo"), onUndo: () => void guard(() => unarchiveTask(db, task.id)) },
        });
    },
    [db, guard, t, toast],
  );

  const unarchive = useCallback(
    async (task: TaskRow) => {
      if (await guard(() => unarchiveTask(db, task.id))) toast({ title: t("tasks.toasts.restored"), variant: "success" });
    },
    [db, guard, t, toast],
  );

  const remove = useCallback(
    async (task: TaskRow) => {
      const ok = await guard(() => softDeleteTask(db, task.id));
      if (ok)
        toast({
          title: t("tasks.toasts.deleted"),
          undo: { label: t("common.actions.undo"), onUndo: () => void guard(() => restoreTask(db, task.id)) },
        });
      return Boolean(ok);
    },
    [db, guard, t, toast],
  );

  const duplicate = useCallback(
    async (task: TaskRow) => {
      const copy = await guard(() => duplicateTask(db, task.id));
      if (copy) toast({ title: t("tasksPage.toasts.duplicated"), variant: "success" });
      return copy;
    },
    [db, guard, t, toast],
  );

  const update = useCallback(
    (task: TaskRow, patch: TaskUpdate) => guard(() => updateTask(db, task.id, patch, { expectedVersion: task.version })),
    [db, guard],
  );

  /** Applies one operation to many tasks; reports how many succeeded. */
  const bulk = useCallback(
    async (tasks: readonly TaskRow[], op: "complete" | "archive" | "delete" | { patch: TaskUpdate }) => {
      const results = await Promise.allSettled(
        tasks.map((task) =>
          op === "complete"
            ? completeTask(db, task.id)
            : op === "archive"
              ? archiveTask(db, task.id)
              : op === "delete"
                ? softDeleteTask(db, task.id)
                : updateTask(db, task.id, op.patch),
        ),
      );
      await refresh();
      const ok = results.filter((r) => r.status === "fulfilled").length;
      const failed = results.length - ok;
      toast({
        title: t("tasksPage.bulk.done", { count: ok }),
        ...(failed ? { description: t("tasksPage.bulk.failed", { count: failed }), variant: "warning" as const } : { variant: "success" as const }),
      });
      return ok;
    },
    [db, refresh, t, toast],
  );

  return { complete, reopen, archive, unarchive, remove, duplicate, update, bulk, refresh };
}
