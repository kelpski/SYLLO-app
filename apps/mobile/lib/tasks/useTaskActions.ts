/**
 * Task actions with haptics, Undo toasts and offline support (everything goes through the
 * queue). Undo cancels the queued change if it hasn't been sent, otherwise queues the inverse.
 */
import type { TaskRow } from "@syllo/database";

import { useToast } from "@/components/ui";

import { postponeTask, setTaskCompleted } from "../data/mutations";
import { useToday } from "../data/hooks";
import { haptics } from "../haptics";
import { useT } from "../i18n";
import { useSyncEngine } from "../offline/OfflineProvider";

export function useTaskActions() {
  const engine = useSyncEngine();
  const toast = useToast();
  const t = useT();
  const today = useToday();

  const undoable = async (label: string, run: () => Promise<{ id: string }>, inverse: () => Promise<unknown>) => {
    if (!engine) return;
    const m = await run();
    toast.show({
      message: label,
      tone: "success",
      action: {
        label: t("common.actions.undo"),
        onPress: () => {
          void (async () => {
            const cancelled = await engine.queue.cancel(m.id);
            if (!cancelled) await inverse();
            haptics.tap();
          })();
        },
      },
    });
  };

  return {
    complete(task: TaskRow) {
      if (!engine) return;
      haptics.success();
      void undoable(
        t("mobile.tasks.completed", { title: task.title }),
        () => setTaskCompleted(engine, task, true),
        () => setTaskCompleted(engine, { id: task.id, version: task.version + 1 }, false),
      );
    },
    uncomplete(task: TaskRow) {
      if (!engine) return;
      haptics.tap();
      void setTaskCompleted(engine, task, false);
    },
    postpone(task: TaskRow, days = 1) {
      if (!engine) return;
      haptics.tap();
      void undoable(
        t("mobile.tasks.postponed", { title: task.title }),
        () => postponeTask(engine, task, today, days),
        () =>
          engine.enqueue({
            entity: "task",
            entityId: task.id,
            op: "update",
            payload: { due_date: task.due_date },
            baseVersion: task.version + 1,
          }),
      );
    },
  };
}
