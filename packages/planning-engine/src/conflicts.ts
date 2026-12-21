/**
 * Conflict detection over a plan: overlapping events/sessions, sessions during sleep, sessions
 * that end after their task's deadline, and days over the daily study limit.
 */
import {
  type Interval,
  addDaysLocal,
  eachDayLocal,
  findOverlaps,
  instantToLocal,
  intersectInterval,
  intervalMinutes,
} from "@syllo/utils";
import { dailyCapMinutes, eventBlocksStudy, nightInterval } from "./availability";
import { taskDeadline } from "./priority";
import {
  type EngineEvent,
  type EngineTask,
  type Message,
  type StudyPreferences,
  msg,
  resolvePreferences,
} from "./types";

export type ConflictKind =
  | "events_overlap"
  | "session_overlaps_event"
  | "sessions_overlap"
  | "session_in_sleep"
  | "session_after_deadline"
  | "daily_limit_exceeded";

export interface Conflict {
  kind: ConflictKind;
  severity: "error" | "warning";
  /** Ids of the events / sessions / tasks involved, sorted. */
  itemIds: string[];
  start: Date;
  end: Date;
  message: Message;
}

/** Minimal session shape (works with `EngineStudySession` and `PlannedSession`). */
export interface SessionLike {
  id: string;
  taskId: string | null;
  start: Date;
  end: Date;
  status?: string;
}

export interface ConflictInput {
  events: readonly EngineEvent[];
  sessions: readonly SessionLike[];
  tasks?: readonly EngineTask[];
  preferences: StudyPreferences;
  /** Ignore items that ended before `now`. */
  now?: Date;
}

const ACTIVE_SESSION = (s: SessionLike) => !s.status || s.status === "planned" || s.status === "in_progress";

export function detectConflicts(input: ConflictInput): Conflict[] {
  const prefs = resolvePreferences(input.preferences);
  const tz = prefs.timezone;
  const nowMs = input.now?.getTime() ?? -Infinity;
  const events = input.events.filter((e) => eventBlocksStudy(e) && e.end.getTime() > nowMs);
  const sessions = input.sessions.filter((s) => ACTIVE_SESSION(s) && s.end.getTime() > nowMs);
  const conflicts: Conflict[] = [];

  type Item = { id: string; kind: "event" | "session"; interval: Interval };
  const items: Item[] = [
    ...events.map((e) => ({ id: e.id, kind: "event" as const, interval: { start: e.start, end: e.end } })),
    ...sessions.map((s) => ({ id: s.id, kind: "session" as const, interval: { start: s.start, end: s.end } })),
  ];
  for (const [i, j] of findOverlaps(items.map((x) => x.interval))) {
    const a = items[i]!;
    const b = items[j]!;
    const overlap = intersectInterval(a.interval, b.interval)!;
    const ids = [a.id, b.id].sort();
    if (a.kind === "event" && b.kind === "event") {
      conflicts.push({
        kind: "events_overlap",
        severity: "warning",
        itemIds: ids,
        ...overlap,
        message: msg("conflict.eventsOverlap", { minutes: intervalMinutes(overlap) }),
      });
    } else if (a.kind === "session" && b.kind === "session") {
      conflicts.push({
        kind: "sessions_overlap",
        severity: "error",
        itemIds: ids,
        ...overlap,
        message: msg("conflict.sessionsOverlap", { minutes: intervalMinutes(overlap) }),
      });
    } else {
      const ev = a.kind === "event" ? a : b;
      conflicts.push({
        kind: "session_overlaps_event",
        severity: "error",
        itemIds: ids,
        ...overlap,
        message: msg("conflict.sessionOverlapsEvent", {
          minutes: intervalMinutes(overlap),
          eventType: events.find((e) => e.id === ev.id)!.type,
        }),
      });
    }
  }

  if (prefs.sleep) {
    for (const s of sessions) {
      const startDate = instantToLocal(s.start, tz).date;
      for (const d of [addDaysLocal(startDate, -1), startDate]) {
        const overlap = intersectInterval(s, nightInterval(d, prefs.sleep, tz));
        if (overlap) {
          conflicts.push({
            kind: "session_in_sleep",
            severity: "warning",
            itemIds: [s.id],
            ...overlap,
            message: msg("conflict.sessionInSleep", { minutes: intervalMinutes(overlap) }),
          });
          break;
        }
      }
    }
  }

  const taskById = new Map((input.tasks ?? []).map((t) => [t.id, t] as const));
  for (const s of sessions) {
    const task = s.taskId ? taskById.get(s.taskId) : undefined;
    if (!task || task.status === "completed" || task.status === "archived") continue;
    const deadline = taskDeadline(task, tz);
    if (deadline && s.end.getTime() > deadline.getTime()) {
      conflicts.push({
        kind: "session_after_deadline",
        severity: "error",
        itemIds: [s.id, task.id].sort(),
        start: s.start,
        end: s.end,
        message: msg("conflict.sessionAfterDeadline", { taskId: task.id }),
      });
    }
  }

  if (sessions.length) {
    const perDay = new Map<string, { minutes: number; ids: string[]; start: number; end: number }>();
    for (const s of sessions) {
      const date = instantToLocal(s.start, tz).date;
      const cur = perDay.get(date) ?? { minutes: 0, ids: [], start: Infinity, end: -Infinity };
      cur.minutes += intervalMinutes(s);
      cur.ids.push(s.id);
      cur.start = Math.min(cur.start, s.start.getTime());
      cur.end = Math.max(cur.end, s.end.getTime());
      perDay.set(date, cur);
    }
    const dates = [...perDay.keys()].sort();
    for (const date of eachDayLocal(dates[0]!, dates[dates.length - 1]!)) {
      const day = perDay.get(date);
      if (!day) continue;
      const limit = dailyCapMinutes(prefs, date);
      if (day.minutes > limit) {
        conflicts.push({
          kind: "daily_limit_exceeded",
          severity: "warning",
          itemIds: day.ids.sort(),
          start: new Date(day.start),
          end: new Date(day.end),
          message: msg("conflict.dailyLimitExceeded", { date, minutes: Math.round(day.minutes), limit }),
        });
      }
    }
  }

  return conflicts.sort(
    (a, b) =>
      a.start.getTime() - b.start.getTime() ||
      a.kind.localeCompare(b.kind) ||
      a.itemIds.join(",").localeCompare(b.itemIds.join(",")),
  );
}

/** `true` when the plan has no blocking (error-severity) conflicts. */
export function isPlanValid(input: ConflictInput): boolean {
  return detectConflicts(input).every((c) => c.severity !== "error");
}
