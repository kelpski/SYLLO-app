/**
 * Priority shown in the UI (same rule as web): a manual override wins; otherwise an active task
 * past its due date is always CRITICAL, whatever the stored `priority_level`; otherwise the live
 * engine result, falling back to the stored level. Inactive tasks show no priority. Pure.
 */
import type { PriorityLevel, TaskStatus } from "@syllo/types";

export interface PriorityTaskLike {
  status: TaskStatus;
  due_date: string | null;
  manual_priority: PriorityLevel | null;
  priority_level: PriorityLevel | null;
}

export function displayPriority(task: PriorityTaskLike, today: string, computed?: PriorityLevel | null): PriorityLevel | null {
  if (task.status !== "todo" && task.status !== "in_progress") return null;
  if (task.manual_priority) return task.manual_priority;
  if (task.due_date && task.due_date < today) return "critical";
  return computed ?? task.priority_level;
}
