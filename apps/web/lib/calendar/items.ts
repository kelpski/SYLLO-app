/**
 * Normalises everything that appears on the calendar into one `CalendarItem` shape:
 * manual/external events, recurring series occurrences, the weekly school timetable,
 * study sessions and task deadlines.
 */
import type {
  CalendarEventRow,
  RecurringEventRow,
  SchoolLessonRow,
  StudySessionRow,
  SubjectRow,
  TaskRow,
} from "@syllo/database";
import { addDays, dateRange, isoWeekday, localIsoDate, zonedTimeToInstant, type IsoDate } from "../time";
import { expandOccurrenceDates } from "./rrule";

export type CalendarItemKind = "event" | "recurring" | "lesson" | "session" | "deadline";

export interface CalendarItem {
  /** Unique per rendered occurrence. */
  key: string;
  kind: CalendarItemKind;
  /** Row id (event, series, lesson, session or task). */
  sourceId: string;
  title: string;
  subtitle?: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
  /** Local date (for all-day items and month cells). */
  date: IsoDate;
  eventType: string;
  subjectId: string | null;
  /** Hex colour from the row or its subject. */
  color: string | null;
  /** Fixed items need confirmation before moving. */
  fixed: boolean;
  /** Whether the student may move/resize it at all in the UI. */
  movable: boolean;
  external: boolean;
  /** For recurring occurrences: the occurrence's original start (recurrence_id). */
  occurrenceStart?: Date;
  status?: string;
}

export interface CalendarSources {
  events: CalendarEventRow[];
  recurring: RecurringEventRow[];
  overrides: CalendarEventRow[];
  lessons: SchoolLessonRow[];
  sessions: StudySessionRow[];
  deadlines: TaskRow[];
  subjects: SubjectRow[];
}

export interface CalendarRange {
  from: IsoDate;
  to: IsoDate;
  timeZone: string;
}

function weekParityMatches(parity: string, date: IsoDate): boolean {
  if (parity !== "odd" && parity !== "even") return true;
  // ISO week number parity.
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return parity === "odd" ? week % 2 === 1 : week % 2 === 0;
}

export function buildCalendarItems(src: CalendarSources, range: CalendarRange): CalendarItem[] {
  const { timeZone } = range;
  const subjectColor = new Map(src.subjects.map((s) => [s.id, s.color]));
  const subjectName = new Map(src.subjects.map((s) => [s.id, s.name]));
  const colorFor = (own: string | null | undefined, subjectId: string | null) => own ?? (subjectId ? (subjectColor.get(subjectId) ?? null) : null);
  const items: CalendarItem[] = [];

  for (const e of src.events) {
    if (e.recurring_event_id) continue; // overrides are applied below
    const external = e.owner === "external";
    if (e.all_day && e.start_date && e.end_date) {
      for (const d of dateRange(e.start_date < range.from ? range.from : e.start_date, e.end_date > range.to ? range.to : e.end_date)) {
        items.push({
          key: `event:${e.id}:${d}`,
          kind: "event",
          sourceId: e.id,
          title: e.title,
          subtitle: e.location,
          start: zonedTimeToInstant(d, "00:00", timeZone),
          end: zonedTimeToInstant(addDays(d, 1), "00:00", timeZone),
          allDay: true,
          date: d,
          eventType: e.event_type,
          subjectId: e.subject_id,
          color: colorFor(e.color, e.subject_id),
          fixed: e.is_fixed,
          movable: false,
          external,
        });
      }
    } else if (e.starts_at && e.ends_at) {
      const start = new Date(e.starts_at);
      items.push({
        key: `event:${e.id}`,
        kind: "event",
        sourceId: e.id,
        title: e.title,
        subtitle: e.location,
        start,
        end: new Date(e.ends_at),
        allDay: false,
        date: localIsoDate(start, timeZone),
        eventType: e.event_type,
        subjectId: e.subject_id,
        color: colorFor(e.color, e.subject_id),
        fixed: e.is_fixed,
        movable: !external,
        external,
      });
    }
  }

  const overrideByKey = new Map<string, CalendarEventRow>();
  for (const o of src.overrides) {
    if (o.recurring_event_id && o.recurrence_id) overrideByKey.set(`${o.recurring_event_id}:${new Date(o.recurrence_id).toISOString()}`, o);
  }
  for (const r of src.recurring) {
    const dates = expandOccurrenceDates(r.rrule, r.starts_on, range.from, range.to, { untilDate: r.until_date, excluded: r.excluded_dates });
    for (const d of dates) {
      const start = zonedTimeToInstant(d, r.start_time, r.timezone || timeZone);
      const override = overrideByKey.get(`${r.id}:${start.toISOString()}`);
      if (override?.is_cancelled) continue;
      const oStart = override?.starts_at ? new Date(override.starts_at) : start;
      const oEnd = override?.ends_at ? new Date(override.ends_at) : new Date(start.getTime() + r.duration_minutes * 60_000);
      items.push({
        key: `recurring:${r.id}:${start.toISOString()}`,
        kind: "recurring",
        sourceId: r.id,
        title: override?.title ?? r.title,
        subtitle: override?.location ?? r.location,
        start: oStart,
        end: oEnd,
        allDay: false,
        date: localIsoDate(oStart, timeZone),
        eventType: r.event_type,
        subjectId: r.subject_id,
        color: colorFor(r.color, r.subject_id),
        fixed: r.is_fixed,
        movable: false,
        external: false,
        occurrenceStart: start,
      });
    }
  }

  for (const d of dateRange(range.from, range.to)) {
    const wd = isoWeekday(d);
    for (const l of src.lessons) {
      if (l.weekday !== wd) continue;
      if (l.valid_from && d < l.valid_from) continue;
      if (l.valid_until && d > l.valid_until) continue;
      if (!weekParityMatches(l.week_parity, d)) continue;
      const start = zonedTimeToInstant(d, l.start_time, timeZone);
      items.push({
        key: `lesson:${l.id}:${d}`,
        kind: "lesson",
        sourceId: l.id,
        title: l.title ?? (l.subject_id ? (subjectName.get(l.subject_id) ?? "") : ""),
        subtitle: l.room,
        start,
        end: zonedTimeToInstant(d, l.end_time, timeZone),
        allDay: false,
        date: d,
        eventType: "school_lesson",
        subjectId: l.subject_id,
        color: colorFor(null, l.subject_id),
        fixed: true,
        movable: false,
        external: false,
      });
    }
  }

  for (const s of src.sessions) {
    const start = new Date(s.starts_at);
    items.push({
      key: `session:${s.id}`,
      kind: "session",
      sourceId: s.id,
      title: s.title ?? (s.subject_id ? (subjectName.get(s.subject_id) ?? "") : ""),
      start,
      end: new Date(s.ends_at),
      allDay: false,
      date: localIsoDate(start, timeZone),
      eventType: "homework_session",
      subjectId: s.subject_id,
      color: colorFor(null, s.subject_id),
      fixed: s.is_locked || !s.is_flexible,
      movable: !s.is_locked,
      external: false,
      status: s.status,
    });
  }

  for (const t of src.deadlines) {
    if (!t.due_date || t.due_date < range.from || t.due_date > range.to) continue;
    const timed = Boolean(t.due_time);
    const start = timed ? zonedTimeToInstant(t.due_date, t.due_time!, timeZone) : zonedTimeToInstant(t.due_date, "00:00", timeZone);
    items.push({
      key: `deadline:${t.id}`,
      kind: "deadline",
      sourceId: t.id,
      title: t.title,
      subtitle: t.subject_id ? subjectName.get(t.subject_id) : null,
      start,
      end: timed ? new Date(start.getTime() + 15 * 60_000) : zonedTimeToInstant(addDays(t.due_date, 1), "00:00", timeZone),
      allDay: !timed,
      date: t.due_date,
      eventType: "deadline",
      subjectId: t.subject_id,
      color: colorFor(null, t.subject_id),
      fixed: true,
      movable: false,
      external: false,
      status: t.status,
    });
  }

  return items.sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
}

/** Kinds that occupy the student's time (deadlines are markers, not blocks). */
const BLOCKING: ReadonlySet<CalendarItemKind> = new Set(["event", "recurring", "lesson", "session"]);

/** Keys of timed items that overlap another blocking item, with the titles they clash with. */
export function detectConflicts(items: readonly CalendarItem[]): Map<string, string[]> {
  const timed = items.filter((i) => !i.allDay && BLOCKING.has(i.kind) && i.eventType !== "sleep").sort((a, b) => a.start.getTime() - b.start.getTime());
  const out = new Map<string, string[]>();
  const add = (k: string, title: string) => out.set(k, [...(out.get(k) ?? []), title]);
  for (let i = 0; i < timed.length; i++) {
    const a = timed[i]!;
    for (let j = i + 1; j < timed.length; j++) {
      const b = timed[j]!;
      if (b.start.getTime() >= a.end.getTime()) break;
      if (b.end.getTime() > a.start.getTime()) {
        add(a.key, b.title);
        add(b.key, a.title);
      }
    }
  }
  return out;
}

/** Side-by-side layout for overlapping timed items in one day column. */
export function layoutDay(items: readonly CalendarItem[]): Map<string, { column: number; columns: number }> {
  const sorted = [...items].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
  const result = new Map<string, { column: number; columns: number }>();
  let cluster: CalendarItem[] = [];
  let clusterEnd = 0;
  let columnsEnd: number[] = [];
  const flush = () => {
    const n = columnsEnd.length || 1;
    for (const it of cluster) result.set(it.key, { column: result.get(it.key)!.column, columns: n });
    cluster = [];
    columnsEnd = [];
  };
  for (const it of sorted) {
    if (cluster.length && it.start.getTime() >= clusterEnd) flush();
    let col = columnsEnd.findIndex((end) => end <= it.start.getTime());
    if (col === -1) {
      col = columnsEnd.length;
      columnsEnd.push(it.end.getTime());
    } else columnsEnd[col] = it.end.getTime();
    result.set(it.key, { column: col, columns: 1 });
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end.getTime());
  }
  flush();
  return result;
}
