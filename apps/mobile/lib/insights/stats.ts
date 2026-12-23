/** Insights statistics from real rows (pure, unit-tested). Nothing is shown without data. */
import type { StudySessionRow, TaskRow } from "@syllo/database";
import { addDaysLocal, todayIn } from "@syllo/utils";

export interface DayBar {
  date: string;
  completed: number;
  focusMinutes: number;
}

export interface InsightStats {
  days: DayBar[];
  completedThisWeek: number;
  completedLastWeek: number;
  onTimeRate: number | null;
  streakDays: number;
  focusMinutesThisWeek: number;
  focusBySubject: { subjectId: string; minutes: number }[];
  hasEnoughData: boolean;
}

export function computeInsightStats(input: {
  now: Date;
  timeZone: string;
  tasks: readonly TaskRow[];
  sessions: readonly StudySessionRow[];
  days?: number;
}): InsightStats {
  const n = input.days ?? 14;
  const today = todayIn(input.timeZone, input.now);
  const dates = Array.from({ length: n }, (_, i) => addDaysLocal(today, i - n + 1));
  const day = (iso: string | null) => (iso ? todayIn(input.timeZone, new Date(iso)) : null);
  const completed = input.tasks.filter((t) => t.status === "completed" && t.completed_at);
  const sessions = input.sessions.filter((s) => s.status === "completed" && !s.deleted_at);
  const bars = dates.map((date) => ({
    date,
    completed: completed.filter((t) => day(t.completed_at) === date).length,
    focusMinutes: sessions.filter((s) => day(s.completed_at ?? s.ends_at) === date).reduce((sum, s) => sum + (s.actual_minutes ?? s.planned_minutes), 0),
  }));
  const weekStart = addDaysLocal(today, -6);
  const lastWeekStart = addDaysLocal(today, -13);
  const inRange = (d: string | null, from: string, to: string) => d !== null && d >= from && d <= to;
  const thisWeek = completed.filter((t) => inRange(day(t.completed_at), weekStart, today));
  const lastWeek = completed.filter((t) => inRange(day(t.completed_at), lastWeekStart, addDaysLocal(weekStart, -1)));
  const withDue = thisWeek.filter((t) => t.due_date);
  const onTime = withDue.filter((t) => day(t.completed_at)! <= t.due_date!).length;
  let streak = 0;
  for (let i = bars.length - 1; i >= 0; i--) {
    const b = bars[i]!;
    if (b.completed > 0 || b.focusMinutes > 0) streak++;
    else if (i === bars.length - 1) continue; // today not over yet
    else break;
  }
  const bySubject = new Map<string, number>();
  for (const s of sessions) {
    if (!inRange(day(s.completed_at ?? s.ends_at), weekStart, today)) continue;
    const key = s.subject_id ?? (s.task_id ? input.tasks.find((t) => t.id === s.task_id)?.subject_id ?? "none" : "none");
    bySubject.set(key ?? "none", (bySubject.get(key ?? "none") ?? 0) + (s.actual_minutes ?? s.planned_minutes));
  }
  return {
    days: bars,
    completedThisWeek: thisWeek.length,
    completedLastWeek: lastWeek.length,
    onTimeRate: withDue.length ? onTime / withDue.length : null,
    streakDays: streak,
    focusMinutesThisWeek: bars.slice(-7).reduce((s, b) => s + b.focusMinutes, 0),
    focusBySubject: [...bySubject.entries()].map(([subjectId, minutes]) => ({ subjectId, minutes })).sort((a, b) => b.minutes - a.minutes),
    hasEnoughData: completed.length + sessions.length >= 3,
  };
}
