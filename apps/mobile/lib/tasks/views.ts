/** Client-side task views (same bounds as the server via `resolveTaskViewFilter`). Pure. */
import { resolveTaskViewFilter, type TaskRow, type TaskView } from "@syllo/database";
import type { PriorityResult } from "@syllo/planning-engine";

export type MobileTaskView = TaskView | "bySubject" | "byPriority";

export const MOBILE_TASK_VIEWS: readonly MobileTaskView[] = ["today", "tomorrow", "upcoming", "overdue", "week", "all", "bySubject", "byPriority", "completed"];

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function filterTasks(
  tasks: readonly TaskRow[],
  view: MobileTaskView,
  ctx: { timeZone: string; now: Date; query?: string; weekStart?: number },
): TaskRow[] {
  const base: TaskView = view === "bySubject" || view === "byPriority" ? "all" : view;
  const f = resolveTaskViewFilter(base, { timeZone: ctx.timeZone, now: ctx.now, weekStart: ctx.weekStart });
  const q = ctx.query ? fold(ctx.query.trim()) : "";
  const out = tasks.filter((t) => {
    if (!f.statuses.includes(t.status)) return false;
    if (f.requireDueDate && !t.due_date) return false;
    if (f.dueFrom && (!t.due_date || t.due_date < f.dueFrom)) return false;
    if (f.dueTo && (!t.due_date || t.due_date > f.dueTo)) return false;
    if (q && !fold(`${t.title} ${t.description ?? ""}`).includes(q)) return false;
    return true;
  });
  if (f.order === "completed_desc") return out.sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  return out.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || (a.due_time ?? "").localeCompare(b.due_time ?? "") || a.created_at.localeCompare(b.created_at));
}

export interface TaskGroup {
  key: string;
  tasks: TaskRow[];
}

export function groupTasks(tasks: readonly TaskRow[], view: MobileTaskView, priorities: ReadonlyMap<string, PriorityResult>): TaskGroup[] {
  if (view === "bySubject") {
    const m = new Map<string, TaskRow[]>();
    for (const t of tasks) m.set(t.subject_id ?? "none", [...(m.get(t.subject_id ?? "none") ?? []), t]);
    return [...m.entries()].map(([key, list]) => ({ key, tasks: list }));
  }
  if (view === "byPriority") {
    const order = ["critical", "high", "medium", "low"] as const;
    return order
      .map((level) => ({
        key: level,
        tasks: tasks
          .filter((t) => (priorities.get(t.id)?.level ?? t.priority_level ?? "low") === level)
          .sort((a, b) => (priorities.get(b.id)?.score ?? 0) - (priorities.get(a.id)?.score ?? 0)),
      }))
      .filter((g) => g.tasks.length > 0);
  }
  return [{ key: "all", tasks: [...tasks] }];
}
