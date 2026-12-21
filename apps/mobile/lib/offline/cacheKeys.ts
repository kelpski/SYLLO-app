/**
 * Local snapshot cache keys (per user). Each entry stores the last server response so the app
 * opens instantly and works offline. TODO(stage2): row types from `@syllo/types`.
 */
export const cacheKeys = {
  tasks: "tasks",
  deadlines: "deadlines",
  studySessions: "study_sessions",
  subjects: "subjects",
  /** Timetable/lessons for one ISO week, e.g. `timetable:2026-W52`. */
  timetableWeek: (isoWeek: string) => `timetable:${isoWeek}`,
  /** Calendar events for a local date, e.g. `events:2026-12-21`. */
  eventsDay: (isoDate: string) => `events:${isoDate}`,
  todaySummary: "today_summary",
} as const;

/** Snapshot older than this is shown with a "last updated" hint. */
export const STALE_AFTER_MS = 15 * 60_000;

export function isStale(updatedAt: number, now = Date.now()): boolean {
  return now - updatedAt > STALE_AFTER_MS;
}
