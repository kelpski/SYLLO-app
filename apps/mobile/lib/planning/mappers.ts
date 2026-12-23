/**
 * Database rows → planning-engine inputs (`@syllo/planning-engine` engine-local types).
 * Pure: shared by the dashboard, calendar, widgets snapshot and local notifications so the
 * same priorities/summaries are produced online and offline.
 */
import type {
  AvailabilityRuleRow,
  CalendarEventRow,
  RecurringEventRow,
  SchoolLessonRow,
  StudySessionRow,
  TaskRow,
  TaskSubtaskRow,
  UserPreferencesRow,
} from "@syllo/database";
import type { EngineEvent, EngineStudySession, EngineTask, StudyPreferences } from "@syllo/planning-engine";
import {
  addDaysLocal,
  eachDayLocal,
  expandRecurrence,
  localDateTimeToInstant,
  todayIn,
  weekdayOf,
  type LocalDate,
} from "@syllo/utils";

const hm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);

export function taskToEngine(t: TaskRow, subtasks: readonly TaskSubtaskRow[] = []): EngineTask {
  return {
    id: t.id,
    subjectId: t.subject_id,
    type: t.task_type,
    status: t.status,
    dueDate: t.due_date,
    dueTime: hm(t.due_time),
    estimatedMinutes: t.estimated_minutes,
    actualMinutes: t.actual_minutes ?? undefined,
    progressPercent: t.progress_percent,
    difficulty: t.difficulty,
    importance: t.importance,
    manualPriority: t.manual_priority,
    subtasks: subtasks.map((s) => ({ id: s.id, estimatedMinutes: s.estimated_minutes, completed: s.is_completed })),
    createdAt: new Date(t.created_at),
    completedAt: t.completed_at ? new Date(t.completed_at) : null,
  };
}

export function sessionToEngine(s: StudySessionRow): EngineStudySession {
  return {
    id: s.id,
    taskId: s.task_id,
    start: new Date(s.starts_at),
    end: new Date(s.ends_at),
    status: s.status,
    locked: s.is_locked,
    source: s.is_flexible ? "auto" : "manual",
    actualMinutes: s.actual_minutes ?? undefined,
  };
}

/** A unified calendar item for timelines, the calendar tab and widgets. */
export interface CalendarItem {
  id: string;
  kind: "lesson" | "event" | "session" | "deadline";
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  subjectId: string | null;
  /** Explicit colour (events) — subjects resolve their own colour. */
  color: string | null;
  room?: string | null;
  /** Only flexible, unlocked, planned future study sessions can be dragged. */
  movable: boolean;
  /** Source row id (series id for recurring occurrences). */
  sourceId: string;
  eventType?: CalendarEventRow["event_type"];
  isProtected?: boolean;
  status?: StudySessionRow["status"];
  taskId?: string | null;
  version?: number;
}

function lessonActiveOn(l: SchoolLessonRow, date: LocalDate): boolean {
  if (l.valid_from && date < l.valid_from) return false;
  if (l.valid_until && date > l.valid_until) return false;
  if (l.week_parity === "odd" || l.week_parity === "even") {
    // ISO week number parity.
    const d = new Date(`${date}T12:00:00Z`);
    const thursday = new Date(d);
    thursday.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
    const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
    const week = 1 + Math.round(((thursday.getTime() - yearStart.getTime()) / 86_400_000 - 3 + ((yearStart.getUTCDay() + 6) % 7)) / 7);
    return l.week_parity === (week % 2 === 0 ? "even" : "odd");
  }
  return true;
}

export interface BuildItemsInput {
  fromDate: string;
  days: number;
  timeZone: string;
  now: Date;
  lessons: readonly SchoolLessonRow[];
  recurring: readonly RecurringEventRow[];
  events: readonly CalendarEventRow[];
  overrides: readonly CalendarEventRow[];
  sessions: readonly StudySessionRow[];
  tasks?: readonly TaskRow[];
  subjectNames?: ReadonlyMap<string, string>;
  taskTitles?: ReadonlyMap<string, string>;
}

/** Expands lessons, recurring commitments, one-off events, sessions and deadlines in a window. */
export function buildCalendarItems(input: BuildItemsInput): CalendarItem[] {
  const tz = input.timeZone;
  const lastDate = addDaysLocal(input.fromDate, input.days - 1);
  const rangeStart = localDateTimeToInstant(input.fromDate, "00:00", tz);
  const rangeEnd = localDateTimeToInstant(addDaysLocal(input.fromDate, input.days), "00:00", tz);
  const items: CalendarItem[] = [];

  for (const date of eachDayLocal(input.fromDate, lastDate)) {
    const wd = weekdayOf(date);
    for (const l of input.lessons) {
      if (l.weekday !== wd || !lessonActiveOn(l, date)) continue;
      items.push({
        id: `lesson:${l.id}:${date}`,
        kind: "lesson",
        title: l.title ?? (l.subject_id ? input.subjectNames?.get(l.subject_id) ?? "" : ""),
        start: localDateTimeToInstant(date, hm(l.start_time)!, tz),
        end: localDateTimeToInstant(date, hm(l.end_time)!, tz),
        allDay: false,
        subjectId: l.subject_id,
        color: null,
        room: l.room,
        movable: false,
        sourceId: l.id,
        eventType: "school_lesson",
      });
    }
  }

  const overrideByKey = new Map<string, CalendarEventRow>();
  for (const o of input.overrides) if (o.recurring_event_id && o.recurrence_id) overrideByKey.set(`${o.recurring_event_id}:${new Date(o.recurrence_id).getTime()}`, o);

  for (const r of input.recurring) {
    let occ: ReturnType<typeof expandRecurrence> = [];
    try {
      occ = expandRecurrence(
        { startDate: r.starts_on, startTime: hm(r.start_time)!, durationMinutes: r.duration_minutes, rule: r.rrule, exdates: r.excluded_dates },
        rangeStart,
        rangeEnd,
        r.timezone || tz,
      );
    } catch {
      continue; // malformed RRULE: skip rather than crash the calendar
    }
    for (const o of occ) {
      if (r.until_date && o.date > r.until_date) continue;
      const override = overrideByKey.get(`${r.id}:${o.start.getTime()}`);
      if (override?.is_cancelled || override?.deleted_at) continue;
      items.push({
        id: `rec:${r.id}:${o.date}`,
        kind: "event",
        title: override?.title ?? r.title,
        start: override?.starts_at ? new Date(override.starts_at) : o.start,
        end: override?.ends_at ? new Date(override.ends_at) : o.end,
        allDay: false,
        subjectId: r.subject_id,
        color: r.color,
        movable: false,
        sourceId: r.id,
        eventType: r.event_type,
        isProtected: r.is_protected,
      });
    }
  }

  for (const e of input.events) {
    if (e.recurring_event_id || e.is_cancelled || e.deleted_at) continue;
    const allDay = e.all_day;
    const start = allDay ? localDateTimeToInstant(e.start_date!, "00:00", tz) : new Date(e.starts_at!);
    const end = allDay ? localDateTimeToInstant(addDaysLocal(e.end_date ?? e.start_date!, 1), "00:00", tz) : new Date(e.ends_at!);
    items.push({
      id: `event:${e.id}`,
      kind: "event",
      title: e.title,
      start,
      end,
      allDay,
      subjectId: e.subject_id,
      color: e.color,
      movable: false,
      sourceId: e.id,
      eventType: e.event_type,
      isProtected: e.is_protected,
      version: e.version,
    });
  }

  for (const s of input.sessions) {
    if (s.deleted_at || s.status === "skipped") continue;
    const start = new Date(s.starts_at);
    items.push({
      id: `session:${s.id}`,
      kind: "session",
      title: s.title ?? (s.task_id ? input.taskTitles?.get(s.task_id) ?? "" : ""),
      start,
      end: new Date(s.ends_at),
      allDay: false,
      subjectId: s.subject_id,
      color: null,
      movable: s.is_flexible && !s.is_locked && s.status === "planned" && start.getTime() > input.now.getTime(),
      sourceId: s.id,
      status: s.status,
      taskId: s.task_id,
      version: s.version,
    });
  }

  for (const t of input.tasks ?? []) {
    if (!t.due_date || t.due_date < input.fromDate || t.due_date > lastDate || t.status === "archived") continue;
    const time = hm(t.due_time);
    const start = localDateTimeToInstant(t.due_date, time ?? "08:00", tz);
    items.push({
      id: `deadline:${t.id}`,
      kind: "deadline",
      title: t.title,
      start,
      end: start,
      allDay: !time,
      subjectId: t.subject_id,
      color: null,
      movable: false,
      sourceId: t.id,
      taskId: t.id,
    });
  }

  return items.sort((a, b) => a.start.getTime() - b.start.getTime() || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** Calendar items that occupy time → engine events (lessons, commitments, appointments). */
export function itemsToEngineEvents(items: readonly CalendarItem[]): EngineEvent[] {
  return items
    .filter((i) => i.kind === "lesson" || i.kind === "event")
    .map((i) => ({
      id: i.id,
      type: i.eventType ?? (i.kind === "lesson" ? "school_lesson" : "custom"),
      start: i.start,
      end: i.end,
      subjectId: i.subjectId,
      allDay: i.allDay,
      isProtected: i.isProtected,
    }));
}

/** user_preferences + availability_rules → engine StudyPreferences. */
export function preferencesToEngine(
  prefs: UserPreferencesRow | undefined,
  rules: readonly AvailabilityRuleRow[],
  timeZone: string,
): StudyPreferences {
  const sleep = rules.find((r) => r.kind === "sleep" && r.is_active);
  const windows = rules
    .filter((r) => r.is_active && (r.kind === "available" || r.kind === "preferred"))
    .map((r) => ({ weekday: r.weekday, start: hm(r.start_time)!, end: hm(r.end_time)! }));
  if (!prefs) return { timezone: timeZone, studyWindows: windows, sleep: sleep ? { bedtime: hm(sleep.start_time)!, wakeTime: hm(sleep.end_time)! } : undefined };
  return {
    timezone: timeZone,
    weekStart: prefs.week_start,
    studyWindows: windows,
    latestFinish: hm(prefs.latest_finish_time),
    sleep: sleep ? { bedtime: hm(sleep.start_time)!, wakeTime: hm(sleep.end_time)! } : undefined,
    freeWeekdays: prefs.free_days,
    weekendAvailable: prefs.weekend_available,
    maxDailyStudyMinutes: prefs.max_daily_study_minutes,
    maxDailyStudyMinutesWeekend: prefs.weekend_max_study_minutes,
    maxSessionMinutes: prefs.session_length_minutes,
    breakFrequencyMinutes: prefs.session_length_minutes,
    minBreakMinutes: prefs.break_length_minutes,
    deadlineBufferMinutes: prefs.buffer_minutes,
    assessmentLeadDays: prefs.test_prep_lead_days,
    preferredPeriods: prefs.preferred_study_periods,
    taskOrder: prefs.task_order_preference,
  };
}

export { todayIn };
