/**
 * Loads a student's planning state from the database and maps rows to planning-engine inputs.
 * Every query goes through the user-scoped (RLS) client; rows are additionally filtered by
 * user_id so a misconfigured client can never mix students.
 */
import type {
  AvailabilityRuleRow,
  CalendarEventRow,
  ProfileRow,
  RecurringEventRow,
  SchoolLessonRow,
  StudySessionRow,
  SubjectRow,
  SylloClient,
  TaskRow,
  TaskSubtaskRow,
  UserPreferencesRow,
} from "@syllo/database";
import { unwrap } from "@syllo/database";
import type { EngineEvent, EngineStudySession, EngineTask, StudyPreferences } from "@syllo/planning-engine";
import type { EventType, PriorityLevel, StudySessionStatus, StudyTimePreference, TaskOrderPreference, TaskStatus, TaskType } from "@syllo/types";
import {
  addDaysLocal,
  eachDayLocal,
  expandRecurrence,
  localDateTimeToInstant,
  startOfLocalDayInstant,
  todayIn,
  weekdayOf,
} from "@syllo/utils";

export const DEFAULT_TIME_ZONE = "Europe/Riga";

export interface PlanningState {
  userId: string;
  now: Date;
  timezone: string;
  locale: "lv" | "en";
  today: string;
  profile: ProfileRow | null;
  preferencesRow: UserPreferencesRow | null;
  subjects: SubjectRow[];
  taskRows: TaskRow[];
  sessionRows: StudySessionRow[];
  lessonRows: SchoolLessonRow[];
  tasks: EngineTask[];
  events: EngineEvent[];
  sessions: EngineStudySession[];
  preferences: StudyPreferences;
}

const hm = (t: string | null | undefined): string | null => (t ? t.slice(0, 5) : null);

export function toEngineTask(row: TaskRow, subtasks: readonly TaskSubtaskRow[] = []): EngineTask {
  return {
    id: row.id,
    subjectId: row.subject_id,
    type: row.task_type as TaskType,
    status: row.status as TaskStatus,
    dueDate: row.due_date,
    dueTime: hm(row.due_time),
    estimatedMinutes: row.estimated_minutes,
    ...(row.actual_minutes != null ? { actualMinutes: row.actual_minutes } : {}),
    progressPercent: row.progress_percent,
    difficulty: row.difficulty,
    importance: row.importance,
    manualPriority: (row.manual_priority as PriorityLevel | null) ?? null,
    subtasks: subtasks.filter((s) => s.task_id === row.id).map((s) => ({ id: s.id, estimatedMinutes: s.estimated_minutes, completed: s.is_completed })),
    createdAt: new Date(row.created_at),
    completedAt: row.completed_at ? new Date(row.completed_at) : null,
  };
}

/** A session is planner-owned ("auto") when it belongs to a plan version or is flexible and unlocked. */
export function toEngineSession(row: StudySessionRow): EngineStudySession {
  return {
    id: row.id,
    taskId: row.task_id,
    start: new Date(row.starts_at),
    end: new Date(row.ends_at),
    status: row.status as StudySessionStatus,
    locked: row.is_locked,
    source: row.plan_version_id || (row.is_flexible && !row.is_locked) ? "auto" : "manual",
    ...(row.actual_minutes != null ? { actualMinutes: row.actual_minutes } : {}),
  };
}

export function calendarEventToEngine(row: CalendarEventRow, timezone: string): EngineEvent | null {
  if (row.is_cancelled || row.deleted_at) return null;
  if (row.all_day && row.start_date && row.end_date) {
    return {
      id: row.id,
      type: row.event_type as EventType,
      start: startOfLocalDayInstant(row.start_date, timezone),
      end: startOfLocalDayInstant(addDaysLocal(row.end_date, 1), timezone),
      subjectId: row.subject_id,
      allDay: true,
      isProtected: row.is_protected,
    };
  }
  if (!row.starts_at || !row.ends_at) return null;
  return { id: row.id, type: row.event_type as EventType, start: new Date(row.starts_at), end: new Date(row.ends_at), subjectId: row.subject_id, isProtected: row.is_protected };
}

export function expandRecurringToEngine(row: RecurringEventRow, from: Date, to: Date, timezone: string): EngineEvent[] {
  try {
    return expandRecurrence(
      {
        startDate: row.starts_on,
        startTime: row.start_time.slice(0, 5),
        durationMinutes: row.duration_minutes,
        rule: row.until_date ? `${row.rrule.replace(/;?UNTIL=[^;]*/i, "")};UNTIL=${row.until_date.replace(/-/g, "")}` : row.rrule,
        exdates: row.excluded_dates,
      },
      from,
      to,
      row.timezone || timezone,
    ).map((o) => ({
      id: `${row.id}:${o.date}`,
      type: row.event_type as EventType,
      start: o.start,
      end: o.end,
      subjectId: row.subject_id,
      isProtected: row.is_protected,
    }));
  } catch {
    return []; // unparsable RRULE: ignore the series rather than fail planning
  }
}

export function lessonsToEngine(rows: readonly SchoolLessonRow[], fromDate: string, toDate: string, timezone: string): EngineEvent[] {
  const out: EngineEvent[] = [];
  for (const date of eachDayLocal(fromDate, toDate)) {
    const wd = weekdayOf(date);
    for (const l of rows) {
      if (l.weekday !== wd) continue;
      if (l.valid_from && date < l.valid_from) continue;
      if (l.valid_until && date > l.valid_until) continue;
      out.push({
        id: `${l.id}:${date}`,
        type: "school_lesson",
        start: localDateTimeToInstant(date, l.start_time.slice(0, 5), timezone),
        end: localDateTimeToInstant(date, l.end_time.slice(0, 5), timezone),
        subjectId: l.subject_id,
        isProtected: true,
      });
    }
  }
  return out;
}

export function toStudyPreferences(prefs: UserPreferencesRow | null, rules: readonly AvailabilityRuleRow[], timezone: string): StudyPreferences {
  const active = rules.filter((r) => r.is_active);
  const windows = active.filter((r) => r.kind === "available" || r.kind === "preferred").map((r) => ({ weekday: r.weekday, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) }));
  const sleep = active.find((r) => r.kind === "sleep");
  const base: StudyPreferences = {
    timezone,
    studyWindows: windows,
    ...(sleep ? { sleep: { bedtime: sleep.start_time.slice(0, 5), wakeTime: sleep.end_time.slice(0, 5) } } : {}),
  };
  if (!prefs) return base;
  return {
    ...base,
    weekStart: prefs.week_start,
    latestFinish: hm(prefs.latest_finish_time),
    freeWeekdays: prefs.free_days,
    weekendAvailable: prefs.weekend_available,
    maxDailyStudyMinutes: prefs.max_daily_study_minutes,
    maxDailyStudyMinutesWeekend: prefs.weekend_max_study_minutes,
    maxSessionMinutes: Math.max(20, prefs.session_length_minutes),
    breakFrequencyMinutes: Math.max(20, prefs.session_length_minutes),
    minBreakMinutes: prefs.break_length_minutes,
    deadlineBufferMinutes: prefs.buffer_minutes,
    assessmentLeadDays: prefs.test_prep_lead_days,
    preferredPeriods: prefs.preferred_study_periods as StudyTimePreference[],
    taskOrder: prefs.task_order_preference as TaskOrderPreference,
  };
}

export interface LoadOptions {
  now?: Date;
  /** Local days to look ahead for events/sessions (default 14). */
  horizonDays?: number;
  /** Days to look back for sessions (missed/overran detection, default 1). */
  lookbackDays?: number;
}

/** Loads everything the planning engine needs for one student. */
export async function loadPlanningState(db: SylloClient, userId: string, options: LoadOptions = {}): Promise<PlanningState> {
  const now = options.now ?? new Date();
  const horizon = options.horizonDays ?? 14;
  const [profileRes, prefsRes, rulesRes] = await Promise.all([
    db.from("profiles").select("*").eq("user_id", userId).maybeSingle(),
    db.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
    db.from("availability_rules").select("*").eq("user_id", userId),
  ]);
  const profile = (profileRes.data as ProfileRow | null) ?? null;
  const timezone = profile?.timezone || DEFAULT_TIME_ZONE;
  const today = todayIn(timezone, now);
  const fromDate = addDaysLocal(today, -(options.lookbackDays ?? 1));
  const toDate = addDaysLocal(today, horizon);
  const from = startOfLocalDayInstant(fromDate, timezone);
  const to = startOfLocalDayInstant(addDaysLocal(toDate, 1), timezone);

  const [subjectsRes, tasksRes, subtasksRes, sessionsRes, eventsRes, allDayRes, recurringRes, lessonsRes] = await Promise.all([
    db.from("subjects").select("*").eq("user_id", userId).is("deleted_at", null),
    db.from("tasks").select("*").eq("user_id", userId).is("deleted_at", null).in("status", ["todo", "in_progress", "completed"]),
    db.from("task_subtasks").select("*").eq("user_id", userId),
    db.from("study_sessions").select("*").eq("user_id", userId).is("deleted_at", null).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
    db.from("calendar_events").select("*").eq("user_id", userId).is("deleted_at", null).eq("all_day", false).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
    db.from("calendar_events").select("*").eq("user_id", userId).is("deleted_at", null).eq("all_day", true).lte("start_date", toDate).gte("end_date", fromDate),
    db.from("recurring_events").select("*").eq("user_id", userId),
    db.from("school_lessons").select("*").eq("user_id", userId),
  ]);
  const subjects = unwrap(subjectsRes, "planning.subjects") as SubjectRow[];
  const taskRows = (unwrap(tasksRes, "planning.tasks") as TaskRow[]).filter((t) => t.user_id === userId);
  const subtasks = unwrap(subtasksRes, "planning.subtasks") as TaskSubtaskRow[];
  const sessionRows = (unwrap(sessionsRes, "planning.sessions") as StudySessionRow[]).filter((s) => s.user_id === userId);
  const lessonRows = unwrap(lessonsRes, "planning.lessons") as SchoolLessonRow[];
  const eventRows = [...(unwrap(eventsRes, "planning.events") as CalendarEventRow[]), ...(unwrap(allDayRes, "planning.allDay") as CalendarEventRow[])].filter(
    (e) => e.user_id === userId && !e.recurring_event_id,
  );
  const recurring = unwrap(recurringRes, "planning.recurring") as RecurringEventRow[];

  const events: EngineEvent[] = [
    ...eventRows.map((e) => calendarEventToEngine(e, timezone)).filter((e): e is EngineEvent => e !== null),
    ...recurring.flatMap((r) => expandRecurringToEngine(r, from, to, timezone)),
    ...lessonsToEngine(lessonRows, fromDate, toDate, timezone),
  ];

  return {
    userId,
    now,
    timezone,
    locale: (profile?.locale as "lv" | "en") ?? "lv",
    today,
    profile,
    preferencesRow: (prefsRes.data as UserPreferencesRow | null) ?? null,
    subjects,
    taskRows,
    sessionRows,
    lessonRows,
    tasks: taskRows.map((t) => toEngineTask(t, subtasks)),
    events,
    sessions: sessionRows.map(toEngineSession),
    preferences: toStudyPreferences((prefsRes.data as UserPreferencesRow | null) ?? null, (rulesRes.data as AvailabilityRuleRow[] | null) ?? [], timezone),
  };
}
