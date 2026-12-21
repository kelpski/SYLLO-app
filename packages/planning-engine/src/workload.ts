/**
 * Workload forecasting: planned study minutes per day/week, high-pressure days, free-time
 * estimates, distribution by subject and redistribution suggestions.
 *
 * Pressure of a day = planned / daily cap:
 *   > 1.0 → `overloaded`, ≥ highPressureRatio (0.85) → `high`, ≥ 0.4 → `normal`, else `low`.
 *   A day with ≥ 2 assessments due the next day is at least `high`.
 * Suggestions move flexible sessions off overloaded/high days to the lightest earlier day
 * (or later day, still before the task's deadline) whose load stays ≤ 60 % after the move.
 */
import {
  type LocalDate,
  addDaysLocal,
  instantToLocal,
  intervalMinutes,
  startOfWeekLocal,
  todayIn,
} from "@syllo/utils";
import { type DayAvailability, computeAvailability } from "./availability";
import { isAssessment, taskDeadline } from "./priority";
import {
  type EngineEvent,
  type EngineTask,
  type Message,
  type StudyPreferences,
  msg,
  resolvePreferences,
} from "./types";

export type PressureLevel = "low" | "normal" | "high" | "overloaded";

export interface WorkloadSession {
  id: string;
  taskId: string | null;
  start: Date;
  end: Date;
  fixed?: boolean;
  locked?: boolean;
  source?: "auto" | "manual";
  status?: string;
}

export interface WorkloadDay {
  date: LocalDate;
  plannedMinutes: number;
  capMinutes: number;
  /** Free study-window minutes not yet used by sessions. */
  freeMinutes: number;
  /** Rough free time for the student: free windows minus planned study. */
  freeTimeEstimateMinutes: number;
  pressure: PressureLevel;
  assessmentsNextDay: number;
  deadlinesCount: number;
  bySubject: Record<string, number>;
  message: Message | null;
}

export interface RedistributionSuggestion {
  sessionId: string;
  taskId: string | null;
  fromDate: LocalDate;
  toDate: LocalDate;
  minutes: number;
  message: Message;
}

export interface WorkloadForecast {
  days: WorkloadDay[];
  weeks: Array<{ weekStart: LocalDate; plannedMinutes: number; capMinutes: number }>;
  totalPlannedMinutes: number;
  bySubject: Record<string, number>;
  highPressureDays: LocalDate[];
  suggestions: RedistributionSuggestion[];
}

export interface WorkloadInput {
  now: Date;
  tasks: readonly EngineTask[];
  events: readonly EngineEvent[];
  sessions: readonly WorkloadSession[];
  preferences: StudyPreferences;
  days?: number;
  highPressureRatio?: number;
}

/** Subject key used for sessions/tasks without a subject. */
export const NO_SUBJECT = "none";

const isActiveSession = (s: WorkloadSession) => !s.status || s.status === "planned" || s.status === "in_progress";
const isMovable = (s: WorkloadSession) =>
  !s.fixed && !s.locked && s.source !== "manual" && (!s.status || s.status === "planned");

export function pressureOf(planned: number, cap: number, highRatio = 0.85): PressureLevel {
  if (cap <= 0) return planned > 0 ? "overloaded" : "low";
  const r = planned / cap;
  if (r > 1) return "overloaded";
  if (r >= highRatio) return "high";
  if (r >= 0.4) return "normal";
  return "low";
}

export function forecastWorkload(input: WorkloadInput): WorkloadForecast {
  const prefs = resolvePreferences(input.preferences);
  const tz = prefs.timezone;
  const highRatio = input.highPressureRatio ?? 0.85;
  const today = todayIn(tz, input.now);
  const n = Math.max(1, input.days ?? 7);
  const last = addDaysLocal(today, n - 1);
  const availability = computeAvailability({ from: today, to: last, preferences: prefs, events: input.events, now: input.now });
  const availByDate = new Map<string, DayAvailability>(availability.map((d) => [d.date, d] as const));
  const taskById = new Map(input.tasks.map((t) => [t.id, t] as const));
  const sessions = input.sessions.filter(isActiveSession);

  const days: WorkloadDay[] = availability.map((a) => {
    const daySessions = sessions.filter((s) => instantToLocal(s.start, tz).date === a.date);
    const planned = daySessions.reduce((sum, s) => sum + intervalMinutes(s), 0);
    const bySubject: Record<string, number> = {};
    for (const s of daySessions) {
      const key = (s.taskId && taskById.get(s.taskId)?.subjectId) || NO_SUBJECT;
      bySubject[key] = (bySubject[key] ?? 0) + intervalMinutes(s);
    }
    const nextDay = addDaysLocal(a.date, 1);
    const assessmentsNextDay = input.tasks.filter(
      (t) => (t.status === "todo" || t.status === "in_progress") && isAssessment(t.type) && t.dueDate === nextDay,
    ).length;
    const deadlinesCount = input.tasks.filter(
      (t) => (t.status === "todo" || t.status === "in_progress") && t.dueDate === a.date,
    ).length;
    // Planned sessions occupy part of the free windows (availability excludes no sessions here)
    const freeMinutes = Math.max(0, a.freeMinutes - planned);
    let pressure = pressureOf(planned, a.capMinutes, highRatio);
    if (assessmentsNextDay >= 2 && (pressure === "low" || pressure === "normal")) pressure = "high";
    let message: Message | null = null;
    if (pressure === "overloaded") message = msg("workload.day.overloaded", { minutes: Math.round(planned), limit: a.capMinutes });
    else if (pressure === "high") message = msg("workload.day.highPressure", { minutes: Math.round(planned), assessments: assessmentsNextDay });
    else if (planned === 0 && a.freeMinutes > 0) message = msg("workload.day.free");
    return {
      date: a.date,
      plannedMinutes: Math.round(planned),
      capMinutes: a.capMinutes,
      freeMinutes: Math.round(freeMinutes),
      freeTimeEstimateMinutes: Math.round(Math.max(0, a.freeMinutes - planned)),
      pressure,
      assessmentsNextDay,
      deadlinesCount,
      bySubject,
      message,
    };
  });

  const weeksMap = new Map<string, { weekStart: LocalDate; plannedMinutes: number; capMinutes: number }>();
  for (const d of days) {
    const ws = startOfWeekLocal(d.date, prefs.weekStart);
    const w = weeksMap.get(ws) ?? { weekStart: ws, plannedMinutes: 0, capMinutes: 0 };
    w.plannedMinutes += d.plannedMinutes;
    w.capMinutes += d.capMinutes;
    weeksMap.set(ws, w);
  }
  const bySubject: Record<string, number> = {};
  for (const d of days) for (const [k, v] of Object.entries(d.bySubject)) bySubject[k] = (bySubject[k] ?? 0) + v;

  // --- Redistribution suggestions ---------------------------------------------------------
  const load = new Map(days.map((d) => [d.date, d.plannedMinutes] as const));
  const suggestions: RedistributionSuggestion[] = [];
  for (const d of days) {
    if (d.pressure !== "high" && d.pressure !== "overloaded") continue;
    const movable = sessions
      .filter((s) => instantToLocal(s.start, tz).date === d.date && isMovable(s))
      .sort((a, b) => intervalMinutes(b) - intervalMinutes(a) || (a.id < b.id ? -1 : 1));
    for (const s of movable) {
      if ((load.get(d.date) ?? 0) <= d.capMinutes * 0.75) break;
      const minutes = intervalMinutes(s);
      const task = s.taskId ? taskById.get(s.taskId) : undefined;
      const deadline = task ? taskDeadline(task, tz) : null;
      const candidates = days
        .filter((o) => o.date !== d.date)
        .filter((o) => {
          const a = availByDate.get(o.date)!;
          const after = (load.get(o.date) ?? 0) + minutes;
          if (after > o.capMinutes * 0.6) return false;
          if (a.freeMinutes - (load.get(o.date) ?? 0) < minutes) return false;
          // must still finish before the deadline: the target day must end before it
          if (deadline && o.date >= instantToLocal(deadline, tz).date) return false;
          return o.date >= today;
        })
        .sort((x, y) => {
          // prefer earlier days (do it sooner), then lighter ones
          const xe = x.date < d.date ? 0 : 1;
          const ye = y.date < d.date ? 0 : 1;
          return xe - ye || (load.get(x.date) ?? 0) - (load.get(y.date) ?? 0) || (x.date < y.date ? -1 : 1);
        });
      const target = candidates[0];
      if (!target) continue;
      load.set(d.date, (load.get(d.date) ?? 0) - minutes);
      load.set(target.date, (load.get(target.date) ?? 0) + minutes);
      suggestions.push({
        sessionId: s.id,
        taskId: s.taskId,
        fromDate: d.date,
        toDate: target.date,
        minutes,
        message: msg("workload.suggestion.moveSession", { fromDate: d.date, toDate: target.date, minutes, taskId: s.taskId ?? "" }),
      });
    }
  }

  return {
    days,
    weeks: [...weeksMap.values()].sort((a, b) => (a.weekStart < b.weekStart ? -1 : 1)),
    totalPlannedMinutes: days.reduce((s, d) => s + d.plannedMinutes, 0),
    bySubject,
    highPressureDays: days.filter((d) => d.pressure === "high" || d.pressure === "overloaded").map((d) => d.date),
    suggestions,
  };
}
