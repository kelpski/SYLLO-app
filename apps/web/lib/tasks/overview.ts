/** Pure dashboard computations (testable without React). */
import type { TaskRow } from "@syllo/database";
import { ASSESSMENT_TASK_TYPES, PRIORITY_LEVELS, type TaskType } from "@syllo/types";
import type { CalendarItem } from "../calendar/items";
import { localIsoDate, type IsoDate } from "../time";
import { daysBetweenDates, effectivePriority } from "./filters";

export interface DailySummary {
  total: number;
  done: number;
  remaining: number;
  /** Estimated minutes left on today's + overdue work (scaled by progress). */
  remainingMinutes: number;
  /** Tasks without an estimate among the remaining ones. */
  unestimated: number;
}

export function remainingMinutesOf(task: Pick<TaskRow, "estimated_minutes" | "progress_percent">): number | null {
  if (task.estimated_minutes == null) return null;
  return Math.round(task.estimated_minutes * (1 - task.progress_percent / 100));
}

export function dailySummary(input: { dueToday: TaskRow[]; overdue: TaskRow[]; completedRecently: TaskRow[]; today: IsoDate; timeZone: string }): DailySummary {
  const doneToday = input.completedRecently.filter(
    (t) => t.due_date === input.today || (t.completed_at !== null && localIsoDate(new Date(t.completed_at), input.timeZone) === input.today && t.due_date !== null && t.due_date <= input.today),
  );
  const open = [...input.dueToday, ...input.overdue];
  let minutes = 0;
  let unestimated = 0;
  for (const t of open) {
    const m = remainingMinutesOf(t);
    if (m === null) unestimated++;
    else minutes += m;
  }
  const doneIds = new Set(doneToday.map((t) => t.id));
  return { total: input.dueToday.length + doneIds.size, done: doneIds.size, remaining: input.dueToday.length, remainingMinutes: minutes, unestimated };
}

const RANK = new Map(PRIORITY_LEVELS.map((p, i) => [p, i]));

/** Most pressing active tasks: overdue first, then stored priority, then deadline. */
export function topPriorities(tasks: readonly TaskRow[], today: IsoDate, limit = 5): TaskRow[] {
  return [...tasks]
    .filter((t) => t.status === "todo" || t.status === "in_progress")
    .sort((a, b) => {
      const ao = a.due_date && a.due_date < today ? 0 : 1;
      const bo = b.due_date && b.due_date < today ? 0 : 1;
      if (ao !== bo) return ao - bo;
      const ap = RANK.get(effectivePriority(a, today) ?? ("" as never)) ?? 9;
      const bp = RANK.get(effectivePriority(b, today) ?? ("" as never)) ?? 9;
      if (ap !== bp) return ap - bp;
      return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
    })
    .slice(0, limit);
}

export function upcomingAssessments(tasks: readonly TaskRow[], today: IsoDate, withinDays = 21): TaskRow[] {
  return tasks
    .filter((t) => ASSESSMENT_TASK_TYPES.includes(t.task_type as TaskType) && t.due_date && daysBetweenDates(today, t.due_date) >= 0 && daysBetweenDates(today, t.due_date) <= withinDays)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
}

/** The lesson in progress or the next one today. */
export function nextLesson(items: readonly CalendarItem[], now: Date): { item: CalendarItem; inProgress: boolean } | null {
  const lessons = items.filter((i) => i.kind === "lesson" && i.end.getTime() > now.getTime()).sort((a, b) => a.start.getTime() - b.start.getTime());
  const first = lessons[0];
  return first ? { item: first, inProgress: first.start.getTime() <= now.getTime() } : null;
}
