/**
 * Analytics aggregations. Every number is computed from the student's own rows (tasks,
 * study sessions, grades); nothing is estimated or invented. Pure functions (tested).
 *
 * Study time of a session = `actual_minutes` when recorded, otherwise `planned_minutes` for a
 * session marked completed, otherwise 0. Sessions are attributed to the local day they start.
 */
import { addDays, localIsoDate, type IsoDate } from "../time";

export type RangePreset = "today" | "week" | "month" | "term" | "custom";

export interface DateRange {
  from: IsoDate;
  to: IsoDate;
}

export interface TaskLike {
  id: string;
  title: string;
  subject_id: string | null;
  task_type: string;
  status: string;
  due_date: string | null;
  completed_at: string | null;
  estimated_minutes: number | null;
  actual_minutes: number | null;
  progress_percent: number;
  deleted_at?: string | null;
}

export interface SessionLike {
  id: string;
  task_id: string | null;
  subject_id: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  planned_minutes: number;
  actual_minutes: number | null;
  deleted_at?: string | null;
}

const diffDays = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function eachDay(range: DateRange): IsoDate[] {
  const n = diffDays(range.from, range.to);
  const out: IsoDate[] = [];
  for (let i = 0; i <= n && i < 400; i++) out.push(addDays(range.from, i));
  return out;
}

export function resolveRange(
  preset: RangePreset,
  today: IsoDate,
  options: { weekStart?: number; term?: DateRange | null; custom?: Partial<DateRange> | null } = {},
): DateRange {
  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "week": {
      const weekStart = options.weekStart ?? 1;
      const wd = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1; // ISO 1..7
      const back = (wd - weekStart + 7) % 7;
      const from = addDays(today, -back);
      return { from, to: addDays(from, 6) };
    }
    case "month": {
      const from = `${today.slice(0, 7)}-01` as IsoDate;
      const next = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 1));
      return { from, to: addDays(next.toISOString().slice(0, 10) as IsoDate, -1) };
    }
    case "term":
      return options.term ?? resolveRange("month", today);
    case "custom": {
      const from = options.custom?.from ?? addDays(today, -6);
      const to = options.custom?.to ?? today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export const inRange = (d: IsoDate | null | undefined, r: DateRange) => Boolean(d) && d! >= r.from && d! <= r.to;

export function sessionMinutes(s: SessionLike): number {
  if (s.actual_minutes !== null && s.actual_minutes !== undefined) return Math.max(0, s.actual_minutes);
  return s.status === "completed" ? Math.max(0, s.planned_minutes) : 0;
}

const live = <T extends { deleted_at?: string | null }>(rows: readonly T[]) => rows.filter((r) => !r.deleted_at);

export interface StudyDay {
  date: IsoDate;
  minutes: number;
}

/** Study minutes per local day over the range (zero-filled). */
export function studyByDay(sessions: readonly SessionLike[], range: DateRange, timeZone: string): StudyDay[] {
  const map = new Map<IsoDate, number>();
  for (const s of live(sessions)) {
    const m = sessionMinutes(s);
    if (!m) continue;
    const d = localIsoDate(new Date(s.starts_at), timeZone);
    if (!inRange(d, range)) continue;
    map.set(d, (map.get(d) ?? 0) + m);
  }
  return eachDay(range).map((date) => ({ date, minutes: map.get(date) ?? 0 }));
}

export interface SummaryMetrics {
  tasksCompleted: number;
  studyMinutes: number;
  /** Over the days of the range that have started (up to today). */
  averageDailyMinutes: number;
  activeDays: number;
  /** Completed tasks with a due date that were finished on/before it (null when none). */
  onTimeRate: number | null;
  onTimeBase: number;
  overdueCount: number;
  upcoming: { taskCount: number; estimatedMinutes: number; plannedSessionMinutes: number; days: number };
}

export function completedLocalDate(t: TaskLike, timeZone: string): IsoDate | null {
  return t.completed_at ? localIsoDate(new Date(t.completed_at), timeZone) : null;
}

const isOpen = (t: TaskLike) => t.status === "todo" || t.status === "in_progress";

export function summarize(input: {
  tasks: readonly TaskLike[];
  sessions: readonly SessionLike[];
  range: DateRange;
  today: IsoDate;
  timeZone: string;
  upcomingDays?: number;
}): SummaryMetrics {
  const { range, today, timeZone } = input;
  const tasks = live(input.tasks);
  const completed = tasks.filter((t) => t.status === "completed" && inRange(completedLocalDate(t, timeZone), range));
  const withDue = completed.filter((t) => t.due_date);
  const onTime = withDue.filter((t) => completedLocalDate(t, timeZone)! <= t.due_date!).length;
  const days = studyByDay(input.sessions, range, timeZone);
  const elapsedDays = days.filter((d) => d.date <= today);
  const studyMinutes = days.reduce((s, d) => s + d.minutes, 0);
  const upcomingDays = input.upcomingDays ?? 7;
  const horizon = addDays(today, upcomingDays - 1);
  const upcomingTasks = tasks.filter((t) => isOpen(t) && t.due_date && t.due_date >= today && t.due_date <= horizon);
  const plannedSessionMinutes = live(input.sessions)
    .filter((s) => s.status === "planned")
    .filter((s) => {
      const d = localIsoDate(new Date(s.starts_at), timeZone);
      return d >= today && d <= horizon;
    })
    .reduce((sum, s) => sum + s.planned_minutes, 0);
  return {
    tasksCompleted: completed.length,
    studyMinutes,
    averageDailyMinutes: elapsedDays.length ? Math.round(studyMinutes / elapsedDays.length) : 0,
    activeDays: days.filter((d) => d.minutes > 0).length,
    onTimeRate: withDue.length ? onTime / withDue.length : null,
    onTimeBase: withDue.length,
    overdueCount: tasks.filter((t) => isOpen(t) && t.due_date && t.due_date < today).length,
    upcoming: {
      taskCount: upcomingTasks.length,
      estimatedMinutes: upcomingTasks.reduce((s, t) => s + Math.round(((t.estimated_minutes ?? 0) * (100 - t.progress_percent)) / 100), 0),
      plannedSessionMinutes,
      days: upcomingDays,
    },
  };
}

export interface SubjectMinutes {
  subjectId: string | null;
  minutes: number;
  share: number;
}

/** Study minutes per subject (session subject, else the linked task's subject), largest first. */
export function minutesBySubject(sessions: readonly SessionLike[], tasks: readonly TaskLike[], range: DateRange, timeZone: string): SubjectMinutes[] {
  const taskSubject = new Map(tasks.map((t) => [t.id, t.subject_id]));
  const map = new Map<string | null, number>();
  for (const s of live(sessions)) {
    const m = sessionMinutes(s);
    if (!m || !inRange(localIsoDate(new Date(s.starts_at), timeZone), range)) continue;
    const subject = s.subject_id ?? (s.task_id ? (taskSubject.get(s.task_id) ?? null) : null);
    map.set(subject, (map.get(subject) ?? 0) + m);
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0);
  return [...map.entries()]
    .map(([subjectId, minutes]) => ({ subjectId, minutes, share: total ? minutes / total : 0 }))
    .sort((a, b) => b.minutes - a.minutes || String(a.subjectId).localeCompare(String(b.subjectId)));
}

export interface DurationPoint {
  taskId: string;
  title: string;
  subjectId: string | null;
  estimated: number;
  actual: number;
  /** actual / estimated */
  ratio: number;
}

/** Completed tasks in range with both an estimate and a recorded actual duration. */
export function durationAccuracy(tasks: readonly TaskLike[], range: DateRange, timeZone: string): { points: DurationPoint[]; totalEstimated: number; totalActual: number; ratio: number | null } {
  const points = live(tasks)
    .filter((t) => t.status === "completed" && inRange(completedLocalDate(t, timeZone), range))
    .filter((t) => (t.estimated_minutes ?? 0) > 0 && (t.actual_minutes ?? 0) > 0)
    .map((t) => ({
      taskId: t.id,
      title: t.title,
      subjectId: t.subject_id,
      estimated: t.estimated_minutes!,
      actual: t.actual_minutes!,
      ratio: Math.round((t.actual_minutes! / t.estimated_minutes!) * 100) / 100,
    }))
    .sort((a, b) => b.ratio - a.ratio);
  const totalEstimated = points.reduce((s, p) => s + p.estimated, 0);
  const totalActual = points.reduce((s, p) => s + p.actual, 0);
  return { points, totalEstimated, totalActual, ratio: totalEstimated ? Math.round((totalActual / totalEstimated) * 100) / 100 : null };
}

export interface WorkloadDay {
  date: IsoDate;
  /** Remaining estimated minutes of open tasks due that day. */
  dueMinutes: number;
  dueCount: number;
  /** Minutes of planned study sessions that day. */
  plannedMinutes: number;
}

export function dailyWorkload(tasks: readonly TaskLike[], sessions: readonly SessionLike[], range: DateRange, timeZone: string): WorkloadDay[] {
  const due = new Map<IsoDate, { m: number; c: number }>();
  for (const t of live(tasks)) {
    if (!isOpen(t) || !t.due_date || !inRange(t.due_date, range)) continue;
    const d = due.get(t.due_date) ?? { m: 0, c: 0 };
    d.m += Math.round(((t.estimated_minutes ?? 0) * (100 - t.progress_percent)) / 100);
    d.c++;
    due.set(t.due_date, d);
  }
  const planned = new Map<IsoDate, number>();
  for (const s of live(sessions)) {
    if (s.status !== "planned" && s.status !== "in_progress") continue;
    const d = localIsoDate(new Date(s.starts_at), timeZone);
    if (!inRange(d, range)) continue;
    planned.set(d, (planned.get(d) ?? 0) + s.planned_minutes);
  }
  return eachDay(range).map((date) => ({ date, dueMinutes: due.get(date)?.m ?? 0, dueCount: due.get(date)?.c ?? 0, plannedMinutes: planned.get(date) ?? 0 }));
}

export interface TrendBucket {
  /** First day of the bucket. */
  start: IsoDate;
  end: IsoDate;
  completed: number;
  onTime: number;
  studyMinutes: number;
}

/** Buckets the range by day (≤ 14 days) or by week (longer ranges). */
export function completionTrend(tasks: readonly TaskLike[], sessions: readonly SessionLike[], range: DateRange, timeZone: string): { unit: "day" | "week"; buckets: TrendBucket[] } {
  const days = eachDay(range);
  const unit = days.length <= 14 ? "day" : "week";
  const size = unit === "day" ? 1 : 7;
  const buckets: TrendBucket[] = [];
  for (let i = 0; i < days.length; i += size) {
    const start = days[i]!;
    const end = days[Math.min(days.length - 1, i + size - 1)]!;
    buckets.push({ start, end, completed: 0, onTime: 0, studyMinutes: 0 });
  }
  const find = (d: IsoDate) => buckets.find((b) => d >= b.start && d <= b.end);
  for (const t of live(tasks)) {
    if (t.status !== "completed") continue;
    const d = completedLocalDate(t, timeZone);
    if (!d) continue;
    const b = find(d);
    if (!b) continue;
    b.completed++;
    if (t.due_date && d <= t.due_date) b.onTime++;
  }
  for (const day of studyByDay(sessions, range, timeZone)) {
    const b = find(day.date);
    if (b) b.studyMinutes += day.minutes;
  }
  return { unit, buckets };
}

export interface HeatmapCell {
  date: IsoDate;
  minutes: number;
  /** 0 = none, 1..4 = quartiles of the month's non-zero days. */
  level: 0 | 1 | 2 | 3 | 4;
  /** ISO weekday 1..7 */
  weekday: number;
}

/** Calendar heatmap of one month (the month containing `anchor`). */
export function monthHeatmap(sessions: readonly SessionLike[], anchor: IsoDate, timeZone: string): HeatmapCell[] {
  const month = resolveRange("month", anchor);
  const days = studyByDay(sessions, month, timeZone);
  const max = Math.max(0, ...days.map((d) => d.minutes));
  return days.map((d) => {
    const ratio = max ? d.minutes / max : 0;
    const level = (d.minutes === 0 ? 0 : ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1) as HeatmapCell["level"];
    const weekday = ((new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    return { date: d.date, minutes: d.minutes, level, weekday };
  });
}

/** Average progress of open tests/exams due within `days` (preparation progress), or null. */
export function preparationProgress(tasks: readonly TaskLike[], today: IsoDate, days = 30): { average: number | null; count: number } {
  const horizon = addDays(today, days);
  const prep = live(tasks).filter(
    (t) => isOpen(t) && ["test", "exam", "summative_assessment", "formative_assessment"].includes(t.task_type) && t.due_date && t.due_date >= today && t.due_date <= horizon,
  );
  if (!prep.length) return { average: null, count: 0 };
  return { average: Math.round(prep.reduce((s, t) => s + t.progress_percent, 0) / prep.length), count: prep.length };
}

/** True when the range holds no data at all (show the empty state instead of zero charts). */
export function hasAnyActivity(tasks: readonly TaskLike[], sessions: readonly SessionLike[]): boolean {
  return live(tasks).length > 0 || live(sessions).length > 0;
}
