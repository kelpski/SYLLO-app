/** Pure filtering, grouping and selection helpers for the assignments views. */
import type { SubjectRow, TaskRow } from "@syllo/database";
import { ASSESSMENT_TASK_TYPES, PRIORITY_LEVELS, type PriorityLevel, type TaskType } from "@syllo/types";
import type { IsoDate } from "../time";

export function daysBetweenDates(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface TaskFilters {
  query: string;
  subjectIds: string[];
  types: TaskType[];
  priorities: PriorityLevel[];
  /** "any" | "with" | "without" a due date. */
  due: "any" | "with" | "without";
  assessmentsOnly: boolean;
}

export const EMPTY_FILTERS: TaskFilters = { query: "", subjectIds: [], types: [], priorities: [], due: "any", assessmentsOnly: false };

/**
 * Priority to DISPLAY. The student's manual override wins; otherwise an active task whose due
 * date has passed is always CRITICAL (spec rule, same as the planning engine), even if the stored
 * `priority_level` was computed before the deadline passed. Pass `today` (student's local date)
 * wherever it is known; the stored level is refreshed in the background (PriorityRefresher, cron).
 */
export function effectivePriority(
  task: Pick<TaskRow, "manual_priority" | "priority_level"> & Partial<Pick<TaskRow, "due_date" | "status">>,
  today?: IsoDate,
): PriorityLevel | null {
  if (task.manual_priority) return task.manual_priority as PriorityLevel;
  if (today && task.due_date && task.due_date < today && (task.status === "todo" || task.status === "in_progress")) return "critical";
  return (task.priority_level ?? null) as PriorityLevel | null;
}

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function filterTasks(tasks: readonly TaskRow[], f: TaskFilters, subjects: readonly SubjectRow[] = [], today?: IsoDate): TaskRow[] {
  const q = normalize(f.query.trim());
  const subjectName = new Map(subjects.map((s) => [s.id, normalize(s.name)]));
  return tasks.filter((task) => {
    if (f.subjectIds.length && !(task.subject_id && f.subjectIds.includes(task.subject_id))) return false;
    if (f.types.length && !f.types.includes(task.task_type as TaskType)) return false;
    if (f.priorities.length) {
      const p = effectivePriority(task, today);
      if (!p || !f.priorities.includes(p)) return false;
    }
    if (f.due === "with" && !task.due_date) return false;
    if (f.due === "without" && task.due_date) return false;
    if (f.assessmentsOnly && !ASSESSMENT_TASK_TYPES.includes(task.task_type as TaskType)) return false;
    if (q) {
      const hay = normalize([task.title, task.description ?? "", task.notes ?? "", task.tags.join(" "), subjectName.get(task.subject_id ?? "") ?? ""].join(" "));
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function countActiveFilters(f: TaskFilters): number {
  return (f.subjectIds.length ? 1 : 0) + (f.types.length ? 1 : 0) + (f.priorities.length ? 1 : 0) + (f.due !== "any" ? 1 : 0) + (f.assessmentsOnly ? 1 : 0);
}

export type GroupBy = "none" | "date" | "subject" | "priority" | "category";

export interface TaskGroup {
  id: string;
  /** i18n key + params, or a literal label (subject names). */
  label: { key: string; params?: Record<string, string | number> } | { text: string };
  color?: string | null;
  tasks: TaskRow[];
}

export function groupTasks(tasks: readonly TaskRow[], by: GroupBy, ctx: { today: IsoDate; subjects: readonly SubjectRow[] }): TaskGroup[] {
  if (by === "none") return [{ id: "all", label: { key: "tasks.views.all" }, tasks: [...tasks] }];
  const groups = new Map<string, TaskGroup>();
  const push = (id: string, label: TaskGroup["label"], task: TaskRow, color?: string | null) => {
    let g = groups.get(id);
    if (!g) {
      g = { id, label, tasks: [], color: color ?? null };
      groups.set(id, g);
    }
    g.tasks.push(task);
  };
  const subjects = new Map(ctx.subjects.map((s) => [s.id, s]));
  for (const task of tasks) {
    if (by === "subject") {
      const s = task.subject_id ? subjects.get(task.subject_id) : undefined;
      if (s) push(`s:${s.id}`, { text: s.name }, task, s.color);
      else push("s:none", { key: "tasks.fields.noSubject" }, task);
    } else if (by === "priority") {
      const p = effectivePriority(task, ctx.today);
      push(`p:${p ?? "none"}`, p ? { key: `priority.levels.${p}` } : { key: "tasksPage.noPriority" }, task);
    } else if (by === "category") {
      push(`c:${task.task_type}`, { key: `tasks.types.${task.task_type}` }, task);
    } else {
      if (!task.due_date) push("d:none", { key: "common.time.noDate" }, task);
      else {
        const diff = daysBetweenDates(ctx.today, task.due_date);
        if (diff < 0 && (task.status === "todo" || task.status === "in_progress")) push("d:overdue", { key: "tasks.views.overdue" }, task);
        else if (diff === 0) push("d:today", { key: "common.time.today" }, task);
        else if (diff === 1) push("d:tomorrow", { key: "common.time.tomorrow" }, task);
        else push(`d:${task.due_date}`, { key: "tasksPage.dueOnDate", params: { date: task.due_date } }, task);
      }
    }
  }
  const out = [...groups.values()];
  const order = (g: TaskGroup): string => {
    if (by === "priority") {
      const p = g.id.slice(2);
      const i = PRIORITY_LEVELS.indexOf(p as PriorityLevel);
      return String(i === -1 ? 9 : i);
    }
    if (by === "subject") {
      const s = subjects.get(g.id.slice(2));
      return s ? String(s.sort_order).padStart(6, "0") + s.name : "zzz";
    }
    if (by === "date") {
      if (g.id === "d:overdue") return "0";
      if (g.id === "d:none") return "z";
      if (g.id === "d:today") return "1";
      if (g.id === "d:tomorrow") return "2";
      return `3${g.id.slice(2)}`;
    }
    return g.id;
  };
  return out.sort((a, b) => order(a).localeCompare(order(b)));
}
