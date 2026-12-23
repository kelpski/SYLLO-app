/**
 * Fetchers for the cached queries (all through `@syllo/database` repositories; RLS scopes every
 * read to the signed-in student). Keys double as SQLite cache keys (offline snapshots, spec §24).
 */
import {
  getUserPreferences,
  listCalendarEvents,
  listGrades,
  listNotificationPreferences,
  listRecurrenceOverrides,
  listRecurringEvents,
  listSchoolLessons,
  listStudySessions,
  listSubjects,
  listTasks,
  type AvailabilityRuleRow,
  type CalendarEventRow,
  type SylloClient,
  type TaskRow,
  type TaskSubtaskRow,
} from "@syllo/database";

export const qk = {
  preferences: "preferences",
  subjects: "subjects",
  tasks: "tasks",
  subtasks: "subtasks",
  lessons: "lessons",
  recurring: "recurring",
  availability: "availability",
  notificationPrefs: "notification_prefs",
  terms: "terms",
  grades: "grades",
  /** Events + overrides for a window, e.g. `events:2026-12-21:14`. */
  events: (fromDate: string, days: number) => `events:${fromDate}:${days}`,
  sessions: (fromDate: string, days: number) => `sessions:${fromDate}:${days}`,
  sessionHistory: "sessions:history",
  notifications: "notifications",
  conversations: "ai:conversations",
} as const;

export interface TasksSnapshot {
  active: TaskRow[];
  /** Completed in the last 60 days (insights, progress, celebration). */
  completed: TaskRow[];
}

export async function fetchTasks(db: SylloClient, timeZone: string): Promise<TasksSnapshot> {
  const [active, completed] = await Promise.all([
    listTasks(db, { view: "all", timeZone }),
    listTasks(db, { view: "completed", timeZone, limit: 300 }),
  ]);
  return { active, completed };
}

export async function fetchAllSubtasks(db: SylloClient): Promise<TaskSubtaskRow[]> {
  const { data, error } = await db.from("task_subtasks").select("*").order("sort_order").limit(2000);
  if (error) throw error;
  return data ?? [];
}

export async function fetchAvailability(db: SylloClient): Promise<AvailabilityRuleRow[]> {
  const { data, error } = await db.from("availability_rules").select("*").eq("is_active", true).order("weekday");
  if (error) throw error;
  return data ?? [];
}

export async function fetchTerms(db: SylloClient) {
  const { data, error } = await db.from("academic_terms").select("*").order("starts_on");
  if (error) throw error;
  return data ?? [];
}

export interface EventsSnapshot {
  events: CalendarEventRow[];
  overrides: CalendarEventRow[];
}

export async function fetchEvents(db: SylloClient, from: Date, to: Date, timeZone: string): Promise<EventsSnapshot> {
  const [events, overrides] = await Promise.all([
    listCalendarEvents(db, { from, to, timeZone }),
    listRecurrenceOverrides(db, { from, to }),
  ]);
  return { events, overrides };
}

export function fetchSessions(db: SylloClient, from: Date, to: Date) {
  return listStudySessions(db, { from, to });
}

export async function fetchSessionHistory(db: SylloClient) {
  const from = new Date(Date.now() - 60 * 86_400_000);
  return listStudySessions(db, { from, to: new Date(Date.now() + 86_400_000), statuses: ["completed", "missed", "skipped"] });
}

export async function fetchNotifications(db: SylloClient) {
  const { data, error } = await db
    .from("notifications")
    .select("*")
    .in("status", ["sent", "scheduled"])
    .lte("scheduled_for", new Date().toISOString())
    .is("dismissed_at", null)
    .order("scheduled_for", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data ?? [];
}

export {
  getUserPreferences as fetchPreferences,
  listSubjects as fetchSubjectsRepo,
  listSchoolLessons as fetchLessons,
  listRecurringEvents as fetchRecurring,
  listNotificationPreferences as fetchNotificationPrefs,
  listGrades as fetchGradesRepo,
};
