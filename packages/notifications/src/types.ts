import type { NotificationCategory, TaskStatus, TaskType } from "@syllo/types";

export interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}

export type NotificationAction = "open" | "complete" | "snooze" | "start_session" | "reschedule";
export type NotificationPriority = "high" | "normal" | "low";

export interface CategoryPreference {
  enabled: boolean;
  /** Minutes before the event (deadline / lesson / session / assessment). */
  leadMinutes?: number[];
  /** Fixed local time "HH:MM" (briefing, summary, weekly report, recommendations). */
  time?: string;
  /** Max notifications of this category per local day. */
  dailyCap?: number;
}

export interface QuietHours {
  /** Local "HH:MM"; the window may wrap midnight (22:00–07:00). */
  start: string;
  end: string;
}

export interface NotificationPreferences {
  /** Master switch. */
  enabled: boolean;
  categories: Partial<Record<NotificationCategory, Partial<CategoryPreference>>>;
  quietHours: QuietHours | null;
  /** Max notifications per local day across all categories. */
  dailyCap: number;
  /** Instant used for date-only deadlines: due date at this local time (school start). */
  defaultDueTime: string;
}

export interface PlannerTask {
  id: string;
  title: string;
  subjectName: string | null;
  taskType: TaskType;
  status: TaskStatus;
  /** Local date 'YYYY-MM-DD' (date-only deadline). */
  dueDate: string | null;
  /** Local 'HH:MM' or null. */
  dueTime: string | null;
  /** Updated-at / version marker (used for updated_assignment keys). */
  completedAt?: string | null;
}

export interface PlannerLesson {
  id: string;
  subjectName: string;
  /** ISO instants */
  start: string;
  end: string;
  room: string | null;
  cancelled?: boolean;
}

export interface PlannerSession {
  id: string;
  taskId: string | null;
  title: string;
  start: string;
  end: string;
  status: "planned" | "in_progress" | "completed" | "missed" | "skipped";
}

/** Assessments that are not tasks (e.g. imported schedule). Assessment-type tasks are included automatically. */
export interface PlannerAssessment {
  id: string;
  taskId: string | null;
  title: string;
  subjectName: string | null;
  date: string;
  time: string | null;
  completed?: boolean;
}

export interface PlannerConflict {
  id: string;
  /** ISO instant the conflict starts. */
  start: string;
  titles: [string, string];
  date: string;
}

export interface AssignmentChange {
  kind: "new" | "updated";
  taskId: string;
  title: string;
  subjectName: string | null;
  /** Import batch id (new) or version marker (updated). */
  batchId: string | null;
  version: string;
  /** ISO instant of the change. */
  at: string;
}

export interface PlannerRecommendation {
  id: string;
  taskId: string | null;
  title: string;
  /** Optional suggested instant; defaults to the category time today/tomorrow. */
  fireAt?: string | null;
}

/** A notification already stored in `scheduled_notifications`. */
export interface ExistingNotification {
  id: string;
  dedupeKey: string;
  category: NotificationCategory;
  fireAt: string;
  status: "scheduled" | "sent" | "cancelled" | "failed";
  /** Fingerprint of the content (to detect changed params). */
  contentHash?: string | null;
}

export interface PlannedNotification {
  dedupeKey: string;
  category: NotificationCategory;
  /** ISO instant. */
  fireAt: string;
  title: MessageRef;
  body: MessageRef;
  /** e.g. zerrlo://tasks/<id> */
  deepLink: string;
  /** Thread / group id for stacking on the device. */
  group: string;
  actions: NotificationAction[];
  priority: NotificationPriority;
  /** Was moved to the end of quiet hours. */
  shiftedByQuietHours: boolean;
  /** Do not deliver after this instant (stale). */
  expiresAt: string | null;
  data: Record<string, string>;
  contentHash: string;
}

export type DropReason = "quiet_hours" | "daily_cap" | "category_cap" | "in_past" | "already_sent";

export interface PlanNotificationsInput {
  now: Date | string;
  timezone: string;
  locale: "lv" | "en";
  preferences: NotificationPreferences;
  tasks: readonly PlannerTask[];
  lessons: readonly PlannerLesson[];
  sessions: readonly PlannerSession[];
  assessments?: readonly PlannerAssessment[];
  conflicts?: readonly PlannerConflict[];
  assignmentChanges?: readonly AssignmentChange[];
  recommendations?: readonly PlannerRecommendation[];
  /** Weekly stats for the Sunday report (computed by the caller). */
  weeklyStats?: { completedTasks: number; studyMinutes: number } | null;
  existing: readonly ExistingNotification[];
  /** Planning horizon (default 48 h). */
  horizonHours?: number;
}

export interface PlanNotificationsResult {
  toSchedule: PlannedNotification[];
  /** Ids of existing scheduled notifications to cancel (obsolete, changed or over cap). */
  toCancel: string[];
  /** Candidates not scheduled and why (for diagnostics/tests). */
  dropped: Array<{ dedupeKey: string; reason: DropReason }>;
}
