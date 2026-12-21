/**
 * Engine-local input/output types. These are plain interfaces deliberately decoupled from the
 * database package: the API layer maps rows → engine inputs.
 *
 * Conventions:
 * - Instants are `Date`s (UTC). Calendar dates are `YYYY-MM-DD` strings (`LocalDate`),
 *   wall-clock times are `HH:mm` strings, both interpreted in `timezone`.
 * - No function reads the clock: `now` is always passed in.
 * - Every user-facing explanation is a {@link Message} (i18n key + params).
 */
import type {
  EventType,
  PriorityLevel,
  StudySessionStatus,
  StudyTimePreference,
  TaskOrderPreference,
  TaskStatus,
  TaskType,
} from "@syllo/types";
import type { LocalDate, LocalTime } from "@syllo/utils";

/** An i18n message: `key` from the catalogue, `params` for interpolation. */
export interface Message {
  key: string;
  params: Record<string, string | number>;
}

export const msg = (key: string, params: Record<string, string | number> = {}): Message => ({ key, params });

export interface EngineSubtask {
  id: string;
  estimatedMinutes: number | null;
  completed: boolean;
}

export interface EngineTask {
  id: string;
  subjectId: string | null;
  type: TaskType;
  status: TaskStatus;
  /** Calendar due date in the user's timezone (`YYYY-MM-DD`), or `null` for no deadline. */
  dueDate: LocalDate | string | null;
  /** Optional due time (`HH:mm`); a date-only deadline is due at 23:59 local. */
  dueTime?: LocalTime | null;
  /** Student's / default estimate of total work in minutes. `null` → default estimate. */
  estimatedMinutes: number | null;
  /** Minutes already spent (from completed study sessions / focus timer). */
  actualMinutes?: number;
  /** Explicit progress 0..100 (takes precedence over `actualMinutes` for remaining work). */
  progressPercent?: number | null;
  /** 1 (easy) … 5 (very hard). */
  difficulty?: number | null;
  /** 1 … 5 academic importance (e.g. weight of the grade). */
  importance?: number | null;
  /** Manual priority override chosen by the student. */
  manualPriority?: PriorityLevel | null;
  /** 0..1 relevance to the student's personal goals. */
  goalRelevance?: number | null;
  /** Ids of tasks that must be completed first. */
  dependsOn?: string[];
  subtasks?: EngineSubtask[];
  /** When the task was created (used for tie-breaking only). */
  createdAt?: Date;
  /** Number of times the student postponed this task (insights). */
  postponeCount?: number;
  completedAt?: Date | null;
}

export interface EngineEvent {
  id: string;
  type: EventType;
  start: Date;
  end: Date;
  subjectId?: string | null;
  allDay?: boolean;
  /**
   * Whether this event blocks study time. Defaults: `true` for timed events, `false` for
   * all-day events and `deadline` markers. Protected time should set `isProtected`.
   */
  blocksStudy?: boolean;
  /** Protected personal time (never scheduled over, never moved). */
  isProtected?: boolean;
  /** Extra buffer kept free before/after (e.g. travel to training). */
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
}

export interface EngineStudySession {
  id: string;
  taskId: string | null;
  start: Date;
  end: Date;
  status: StudySessionStatus;
  /** Locked sessions are never moved by the scheduler. */
  locked: boolean;
  /** `manual` sessions were placed by the student and are treated as fixed. */
  source: "auto" | "manual";
  /** Minutes actually studied (for completed / in-progress sessions). */
  actualMinutes?: number;
  kind?: "work" | "revision";
}

/** A study window for a weekday, e.g. Mon 15:30–20:00. */
export interface AvailabilityRule {
  /** ISO weekday 1 = Monday … 7 = Sunday. */
  weekday: number;
  start: LocalTime;
  /** `HH:mm`; `24:00` allowed. An end ≤ start runs past midnight. */
  end: LocalTime;
}

export interface DateOverride {
  date: LocalDate | string;
  /** Replacement windows for that date; `[]` = unavailable that day. */
  windows: Array<{ start: LocalTime; end: LocalTime }>;
}

export interface StudyPreferences {
  timezone: string;
  /** ISO weekday the week starts on (default 1 = Monday). */
  weekStart?: number;
  /** Study hours per weekday. Empty → defaults (weekdays 15:00–21:00, weekends 10:00–20:00). */
  studyWindows: AvailabilityRule[];
  dateOverrides?: DateOverride[];
  /** Hard cap on the end of any study session (`HH:mm`). */
  latestFinish?: LocalTime | null;
  /** Sleep schedule; sessions are never placed during sleep. */
  sleep?: { bedtime: LocalTime; wakeTime: LocalTime } | null;
  /** Specific free days (holidays, days off) — no study planned. */
  freeDays?: Array<LocalDate | string>;
  /** Weekdays that are always free (e.g. `[7]` = Sundays off). */
  freeWeekdays?: number[];
  /** When `false`, no study is planned on Saturday/Sunday. Default `true`. */
  weekendAvailable?: boolean;
  maxDailyStudyMinutes?: number;
  maxDailyStudyMinutesWeekend?: number | null;
  minSessionMinutes?: number;
  maxSessionMinutes?: number;
  /** Minimum break between two study sessions. */
  minBreakMinutes?: number;
  /** Maximum continuous study before a break is required (caps session length). */
  breakFrequencyMinutes?: number;
  /** Minimum gap kept free before a deadline (homework finished at least this early). */
  deadlineBufferMinutes?: number;
  /** Days before an assessment over which revision is spread. */
  assessmentLeadDays?: number;
  preferredPeriods?: StudyTimePreference[];
  taskOrder?: TaskOrderPreference;
  /** Kept free before/after every blocking event (transition time). Default 0. */
  eventBufferMinutes?: number;
  /** Minute grid sessions start on (default 5). */
  slotGranularityMinutes?: number;
}

export type ResolvedPreferences = Required<
  Omit<StudyPreferences, "sleep" | "latestFinish" | "maxDailyStudyMinutesWeekend">
> & {
  sleep: { bedtime: LocalTime; wakeTime: LocalTime } | null;
  latestFinish: LocalTime | null;
  maxDailyStudyMinutesWeekend: number | null;
};

export const DEFAULT_PREFERENCES: Omit<ResolvedPreferences, "timezone"> = {
  weekStart: 1,
  studyWindows: [],
  dateOverrides: [],
  latestFinish: "21:30",
  sleep: { bedtime: "22:30", wakeTime: "07:00" },
  freeDays: [],
  freeWeekdays: [],
  weekendAvailable: true,
  maxDailyStudyMinutes: 180,
  maxDailyStudyMinutesWeekend: null,
  minSessionMinutes: 20,
  maxSessionMinutes: 50,
  minBreakMinutes: 10,
  breakFrequencyMinutes: 50,
  deadlineBufferMinutes: 60,
  assessmentLeadDays: 4,
  preferredPeriods: [],
  taskOrder: "mixed",
  eventBufferMinutes: 0,
  slotGranularityMinutes: 5,
};

export function resolvePreferences(prefs: StudyPreferences): ResolvedPreferences {
  const merged = { ...DEFAULT_PREFERENCES } as ResolvedPreferences;
  for (const [k, v] of Object.entries(prefs)) {
    if (v !== undefined) (merged as unknown as Record<string, unknown>)[k] = v;
  }
  merged.timezone = prefs.timezone;
  merged.minSessionMinutes = Math.max(5, merged.minSessionMinutes);
  merged.maxSessionMinutes = Math.max(merged.minSessionMinutes, Math.min(merged.maxSessionMinutes, merged.breakFrequencyMinutes || merged.maxSessionMinutes));
  merged.slotGranularityMinutes = Math.max(1, merged.slotGranularityMinutes);
  return merged;
}

/** Statuses counted as "still to do". */
export const ACTIVE_TASK_STATUSES: readonly TaskStatus[] = ["todo", "in_progress"];

export const isActiveTask = (t: EngineTask): boolean => ACTIVE_TASK_STATUSES.includes(t.status);
