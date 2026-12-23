/**
 * Pure bridge between `@syllo/notifications` `planNotifications()` and on-device scheduling:
 * builds planner input from rows, turns planned notifications into local schedule requests and
 * diffs them against what the OS already has scheduled (dedupe key = OS identifier).
 */
import type { NotificationPreferenceRow, StudySessionRow, SubjectRow, TaskRow, UserPreferencesRow } from "@syllo/database";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  planNotifications,
  type ExistingNotification,
  type NotificationPreferences,
  type PlannedNotification,
} from "@syllo/notifications";
import type { NotificationCategory } from "@syllo/types";

import type { CalendarItem } from "../planning/mappers";

/** Categories this device schedules itself (no server push needed). */
export const LOCAL_CATEGORIES: readonly NotificationCategory[] = [
  "study_session_reminder",
  "homework_deadline",
  "assessment_reminder",
  "upcoming_lesson",
];

export function preferencesForPlanner(
  prefs: UserPreferencesRow | undefined,
  rows: readonly NotificationPreferenceRow[],
): NotificationPreferences {
  const categories: NotificationPreferences["categories"] = {};
  for (const r of rows) {
    if (!r.channel_push) categories[r.category] = { enabled: false };
    else categories[r.category] = { enabled: r.enabled, ...(r.lead_minutes != null ? { leadMinutes: [r.lead_minutes] } : {}) };
  }
  return {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    categories,
    quietHours: prefs?.quiet_hours_enabled ? { start: prefs.quiet_hours_start.slice(0, 5), end: prefs.quiet_hours_end.slice(0, 5) } : null,
  };
}

export interface LocalPlanInput {
  now: Date;
  timeZone: string;
  locale: "lv" | "en";
  preferences: NotificationPreferences;
  tasks: readonly TaskRow[];
  sessions: readonly StudySessionRow[];
  lessons: readonly CalendarItem[];
  subjects: ReadonlyMap<string, SubjectRow>;
  /** OS-scheduled notifications with our dedupe keys (identifier) and fire dates. */
  existing: ReadonlyArray<{ identifier: string; fireAt: string | null; category: string | null }>;
  categories?: readonly NotificationCategory[];
}

export interface LocalScheduleRequest {
  identifier: string;
  fireAt: Date;
  category: NotificationCategory;
  title: PlannedNotification["title"];
  body: PlannedNotification["body"];
  deepLink: string;
  categoryIdentifier: "task" | "session" | "general";
  data: Record<string, string>;
}

export function planLocalNotifications(input: LocalPlanInput): { schedule: LocalScheduleRequest[]; cancel: string[] } {
  const allowed = new Set(input.categories ?? LOCAL_CATEGORIES);
  const ours = input.existing.filter((e) => e.category && allowed.has(e.category as NotificationCategory));
  const existing: ExistingNotification[] = ours.map((e) => ({
    id: e.identifier,
    dedupeKey: e.identifier,
    category: e.category as NotificationCategory,
    fireAt: e.fireAt ?? input.now.toISOString(),
    status: "scheduled",
  }));
  const subjectName = (id: string | null) => (id ? input.subjects.get(id)?.name ?? null : null);
  const result = planNotifications({
    now: input.now,
    timezone: input.timeZone,
    locale: input.locale,
    preferences: input.preferences,
    tasks: input.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      subjectName: subjectName(t.subject_id),
      taskType: t.task_type,
      status: t.status,
      dueDate: t.due_date,
      dueTime: t.due_time ? t.due_time.slice(0, 5) : null,
      completedAt: t.completed_at,
    })),
    lessons: input.lessons
      .filter((l) => l.kind === "lesson")
      .map((l) => ({ id: l.id, subjectName: l.title, start: l.start.toISOString(), end: l.end.toISOString(), room: l.room ?? null })),
    sessions: input.sessions
      .filter((s) => !s.deleted_at)
      .map((s) => ({ id: s.id, taskId: s.task_id, title: s.title ?? "", start: s.starts_at, end: s.ends_at, status: s.status })),
    existing,
  });
  const schedule = result.toSchedule
    .filter((n) => allowed.has(n.category))
    .map<LocalScheduleRequest>((n) => ({
      identifier: n.dedupeKey,
      fireAt: new Date(n.fireAt),
      category: n.category,
      title: n.title,
      body: n.body,
      deepLink: n.deepLink,
      categoryIdentifier: n.actions.includes("complete") ? "task" : n.actions.includes("start_session") ? "session" : "general",
      data: { ...n.data, url: n.deepLink, category: n.category },
    }));
  // Already-scheduled identical keys are not rescheduled.
  const have = new Set(ours.map((e) => e.identifier));
  return { schedule: schedule.filter((s) => !have.has(s.identifier)), cancel: result.toCancel };
}
