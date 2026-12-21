import type { EngineEvent, EngineStudySession, EngineTask, StudyPreferences } from "../src";
import { localDateTimeToInstant } from "@syllo/utils";

export const TZ = "Europe/Riga";
/** Monday 21.12.2026 12:00 in Riga. */
export const NOW = new Date("2026-12-21T10:00:00Z");

export const at = (date: string, time: string, tz = TZ): Date => localDateTimeToInstant(date, time, tz);

export function task(id: string, over: Partial<EngineTask> = {}): EngineTask {
  return {
    id,
    subjectId: "math",
    type: "homework",
    status: "todo",
    dueDate: "2026-12-23",
    dueTime: null,
    estimatedMinutes: 45,
    ...over,
  };
}

export function event(id: string, date: string, start: string, end: string, over: Partial<EngineEvent> = {}): EngineEvent {
  return { id, type: "sports_training", start: at(date, start), end: at(date, end), ...over };
}

export function session(
  id: string,
  taskId: string | null,
  date: string,
  start: string,
  end: string,
  over: Partial<EngineStudySession> = {},
): EngineStudySession {
  return { id, taskId, start: at(date, start), end: at(date, end), status: "planned", locked: false, source: "auto", ...over };
}

export const PREFS: StudyPreferences = {
  timezone: TZ,
  weekStart: 1,
  studyWindows: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "15:00", end: "21:00" })).concat(
    [6, 7].map((weekday) => ({ weekday, start: "10:00", end: "18:00" })),
  ),
  latestFinish: "21:30",
  sleep: { bedtime: "22:30", wakeTime: "07:00" },
  maxDailyStudyMinutes: 180,
  minSessionMinutes: 20,
  maxSessionMinutes: 50,
  minBreakMinutes: 10,
  breakFrequencyMinutes: 50,
  deadlineBufferMinutes: 60,
  assessmentLeadDays: 4,
};

export const fmt = (d: Date, tz = TZ): string => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`;
};
