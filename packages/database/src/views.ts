import { addDays, localIsoDate, weekBounds, type IsoDate } from "./dates";
import type { DbEnum } from "./client";

type TaskStatus = DbEnum<"task_status">;

export const TASK_VIEWS = ["today", "tomorrow", "upcoming", "overdue", "week", "all", "completed", "archived"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

export const ACTIVE_TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress"];

export interface TaskViewContext {
  /** Student's IANA timezone, e.g. "Europe/Riga". */
  timeZone: string;
  /** Defaults to the current instant. */
  now?: Date;
  /** ISO weekday the week starts on (1 = Monday). */
  weekStart?: number;
}

/** Declarative filter for a task list view; translated to a PostgREST query by listTasks(). */
export interface TaskViewFilter {
  view: TaskView;
  statuses: readonly TaskStatus[];
  /** Inclusive lower bound on due_date. */
  dueFrom?: IsoDate;
  /** Inclusive upper bound on due_date. */
  dueTo?: IsoDate;
  /** Only tasks with a due date. */
  requireDueDate: boolean;
  order: "due_asc" | "completed_desc" | "archived_desc";
  /** The student's local "today" the filter was computed for. */
  today: IsoDate;
}

/** Pure mapping from a named view to date/status bounds in the student's timezone. */
export function resolveTaskViewFilter(view: TaskView, ctx: TaskViewContext): TaskViewFilter {
  const today = localIsoDate(ctx.now ?? new Date(), ctx.timeZone);
  const base = { view, today, requireDueDate: false, order: "due_asc" as const };
  switch (view) {
    case "today":
      return { ...base, statuses: ACTIVE_TASK_STATUSES, dueFrom: today, dueTo: today, requireDueDate: true };
    case "tomorrow": {
      const tomorrow = addDays(today, 1);
      return { ...base, statuses: ACTIVE_TASK_STATUSES, dueFrom: tomorrow, dueTo: tomorrow, requireDueDate: true };
    }
    case "upcoming":
      return { ...base, statuses: ACTIVE_TASK_STATUSES, dueFrom: addDays(today, 1), requireDueDate: true };
    case "overdue":
      return { ...base, statuses: ACTIVE_TASK_STATUSES, dueTo: addDays(today, -1), requireDueDate: true };
    case "week": {
      const { start, end } = weekBounds(today, ctx.weekStart ?? 1);
      return { ...base, statuses: ACTIVE_TASK_STATUSES, dueFrom: start, dueTo: end, requireDueDate: true };
    }
    case "all":
      return { ...base, statuses: ACTIVE_TASK_STATUSES };
    case "completed":
      return { ...base, statuses: ["completed"], order: "completed_desc" };
    case "archived":
      return { ...base, statuses: ["archived"], order: "archived_desc" };
  }
}

/** Is a task (date-only deadline) overdue for a student whose local date is `today`? */
export function isTaskOverdue(task: { due_date: string | null; status: TaskStatus }, today: IsoDate): boolean {
  return task.due_date !== null && ACTIVE_TASK_STATUSES.includes(task.status) && task.due_date < today;
}

/**
 * Task fields a student can edit that Smart Import / E-klase reconciliation must
 * then preserve (recorded in tasks.locked_fields).
 */
export const RECONCILABLE_TASK_FIELDS = [
  "title",
  "description",
  "subject_id",
  "task_type",
  "custom_type_label",
  "due_date",
  "due_time",
  "estimated_minutes",
  "difficulty",
  "importance",
  "notes",
  "tags",
  "assessment_id",
] as const;
export type ReconcilableTaskField = (typeof RECONCILABLE_TASK_FIELDS)[number];

/** Union of already-locked fields and the reconcilable fields present in `patch` (stable, sorted). */
export function mergeLockedFields(existing: readonly string[] | null | undefined, patch: Record<string, unknown>): string[] {
  const set = new Set(existing ?? []);
  for (const field of RECONCILABLE_TASK_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) set.add(field);
  }
  return [...set].sort();
}

/** Calendar dates touched by the half-open instant range [from, to) in `timeZone`. */
export function instantRangeToLocalDates(from: Date, to: Date, timeZone: string): { fromDate: IsoDate; toDate: IsoDate } {
  if (!(to.getTime() > from.getTime())) throw new RangeError("range end must be after its start");
  return { fromDate: localIsoDate(from, timeZone), toDate: localIsoDate(new Date(to.getTime() - 1), timeZone) };
}
