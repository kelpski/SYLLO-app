/**
 * Widget snapshot contract (v1).
 *
 * The app computes this compact, render-ready JSON whenever relevant data changes and hands it
 * to the widgets (home screen, lock screen, Live Activity). Widgets never query the network or
 * database themselves, so they stay fast, private and work offline.
 *
 * Keep it small (< 16 KB): WidgetKit timelines and Glance RemoteViews have tight memory limits.
 * Times are ISO-8601 instants (UTC, `Z`) except `date`-only fields, which are local `YYYY-MM-DD`.
 */

export const WIDGET_SNAPSHOT_VERSION = 1 as const;

export type WidgetPriority = "critical" | "high" | "medium" | "low";

export interface WidgetSubjectRef {
  /** Subject name as the student entered it (e.g. "Matemātika"). */
  name: string;
  /** Hex colour, e.g. "#635BFF". */
  color: string;
}

export interface WidgetTodaySummary {
  /** Local date this snapshot describes. */
  date: string;
  lessonsCount: number;
  tasksDue: number;
  tasksCompleted: number;
  /** Planned study minutes today. */
  studyMinutesPlanned: number;
  studyMinutesDone: number;
  /** Earliest end of the school day, if known (ISO instant). */
  schoolEndsAt: string | null;
}

export interface WidgetTaskItem {
  id: string;
  title: string;
  subject: WidgetSubjectRef | null;
  priority: WidgetPriority;
  /** Local due date `YYYY-MM-DD`, or null. */
  dueDate: string | null;
  /** Optional local due time `HH:mm`. */
  dueTime: string | null;
  isAssessment: boolean;
  /** Pre-localised due text ("rīt", "Today 14:00"). */
  dueLabel: string;
  /** Deep link opened when tapped, e.g. `werloo://tasks/<id>`. */
  url: string;
}

export interface WidgetLesson {
  subject: WidgetSubjectRef;
  startsAt: string;
  endsAt: string;
  room: string | null;
  url: string;
}

export interface WidgetDeadline {
  id: string;
  title: string;
  subject: WidgetSubjectRef | null;
  dueDate: string;
  kind: "homework" | "assessment" | "project" | "other";
  daysLeft: number;
  dueLabel: string;
  url: string;
}

export interface WidgetProgress {
  /** 0..1 share of today's tasks completed. */
  today: number;
  /** 0..1 share of this week's planned work completed. */
  week: number;
  /** Consecutive days with at least one completed task or study session. */
  streakDays: number;
}

export interface WidgetRecommendation {
  /** Short, already-localised sentence produced by the planning engine (never AI-free-form). */
  text: string;
  /** Action deep link, e.g. `werloo://focus/start?task=<id>`. */
  url: string | null;
}

export interface WidgetWorkloadDay {
  date: string;
  /** Planned minutes of school work that day. */
  minutes: number;
  level: "light" | "moderate" | "heavy" | "overloaded";
  /** Short weekday label ("P", "Mon"). */
  label: string;
}

export interface WidgetFocusSession {
  mode: "focus" | "pomodoro" | "stopwatch";
  phase: "focus" | "short_break" | "long_break";
  status: "running" | "paused" | "break";
  taskTitle: string | null;
  /** When the current phase ends (ISO), null when paused or open-ended. Widgets render a live countdown from it. */
  endsAt: string | null;
  /** Start of the running span, for count-up display (stopwatch). */
  runningSince: string | null;
  elapsedMs: number;
}

export interface WidgetSnapshot {
  version: typeof WIDGET_SNAPSHOT_VERSION;
  /** Locale used for the pre-formatted strings. */
  locale: "en" | "lv";
  /** When the app produced this snapshot (ISO). Widgets show "updated X ago" when stale. */
  lastUpdated: string;
  /** Student chose to hide task/subject names on widgets (lock screen privacy). */
  hideSensitive: boolean;
  /** False when signed out — widgets show a "Sign in to Werloo" state. */
  signedIn: boolean;
  today: WidgetTodaySummary;
  topPriorities: WidgetTaskItem[];
  nextLesson: WidgetLesson | null;
  deadlines: WidgetDeadline[];
  progress: WidgetProgress;
  recommendation: WidgetRecommendation | null;
  weeklyWorkload: WidgetWorkloadDay[];
  activeFocusSession: WidgetFocusSession | null;
  /** Pre-localised UI strings (widgets have no i18n runtime). */
  labels: WidgetLabels;
  /** Task ids completed from an interactive widget, awaiting the app (reconciled on open). */
  completedIds: string[];
  /**
   * Premium (`widgets.premium` from the server's billing status) unlocks every widget. When false
   * the snapshot carries no student data except `freeNextTest`.
   */
  isPro: boolean;
  /**
   * Free plan: the Deadlines widget is unlocked but shows only the next test (`deadlines` holds at
   * most that one item). Every other widget shows the Premium note. Optional for older snapshots.
   */
  freeNextTest?: boolean;
}

export interface WidgetLabels {
  today: string;
  nextLesson: string;
  deadlines: string;
  progress: string;
  recommendation: string;
  workload: string;
  focus: string;
  noLessons: string;
  nothingDue: string;
  allDone: string;
  signIn: string;
  hidden: string;
  startFocus: string;
  updated: string;
  tasksLeft: string;
  room: string;
  /** Calm Premium note shown instead of data. */
  proOnly: string;
  /** Plan name ("Premium" / "Premium plāns"). */
  premium: string;
  /** Title of the free Deadlines widget ("Next test"). Optional for older snapshots. */
  nextTest?: string;
}

export const LIMITS = { topPriorities: 5, deadlines: 6, weeklyWorkload: 7, title: 80 } as const;

const REDACTED_SUBJECT: WidgetSubjectRef = { name: "•••", color: "#94A3B8" };

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/**
 * Applies limits and privacy rules. With `hideSensitive`, titles, subject names, rooms and the
 * recommendation text are replaced so nothing readable leaks onto a lock screen; counts,
 * colours-as-neutral and times remain so the widget is still useful.
 */
export function prepareSnapshot(input: WidgetSnapshot, labels: { hiddenTask: string }): WidgetSnapshot {
  const hide = input.hideSensitive;
  const subj = (s: WidgetSubjectRef | null) => (s ? (hide ? REDACTED_SUBJECT : { ...s, name: truncate(s.name, 40) }) : null);
  return {
    ...input,
    topPriorities: input.topPriorities.slice(0, LIMITS.topPriorities).map((t) => ({
      ...t,
      title: hide ? labels.hiddenTask : truncate(t.title, LIMITS.title),
      subject: subj(t.subject),
    })),
    deadlines: input.deadlines.slice(0, LIMITS.deadlines).map((d) => ({
      ...d,
      title: hide ? labels.hiddenTask : truncate(d.title, LIMITS.title),
      subject: subj(d.subject),
    })),
    nextLesson: input.nextLesson
      ? { ...input.nextLesson, subject: subj(input.nextLesson.subject)!, room: hide ? null : input.nextLesson.room }
      : null,
    recommendation: hide ? null : input.recommendation,
    weeklyWorkload: input.weeklyWorkload.slice(0, LIMITS.weeklyWorkload),
    activeFocusSession: input.activeFocusSession
      ? { ...input.activeFocusSession, taskTitle: hide ? null : input.activeFocusSession.taskTitle }
      : null,
  };
}

/** Signed-out / wiped state: widgets must not keep showing the previous student's data. */
export function emptySnapshot(locale: "en" | "lv", now: Date, localDate: string, labels?: WidgetLabels): WidgetSnapshot {
  return {
    version: WIDGET_SNAPSHOT_VERSION,
    locale,
    lastUpdated: now.toISOString(),
    hideSensitive: false,
    signedIn: false,
    today: { date: localDate, lessonsCount: 0, tasksDue: 0, tasksCompleted: 0, studyMinutesPlanned: 0, studyMinutesDone: 0, schoolEndsAt: null },
    topPriorities: [],
    nextLesson: null,
    deadlines: [],
    progress: { today: 0, week: 0, streakDays: 0 },
    recommendation: null,
    weeklyWorkload: [],
    activeFocusSession: null,
    labels: labels ?? { today: "", nextLesson: "", deadlines: "", progress: "", recommendation: "", workload: "", focus: "", noLessons: "", nothingDue: "", allDone: "", signIn: "", hidden: "", startFocus: "", updated: "", tasksLeft: "", room: "", proOnly: "", premium: "" },
    completedIds: [],
    isPro: false,
  };
}

/** Free plan: no student data reaches the widgets, except the next test for the free Deadlines widget. */
export function premiumPlaceholderSnapshot(
  locale: "en" | "lv",
  now: Date,
  localDate: string,
  labels: WidgetLabels,
  nextTest: WidgetSnapshot["deadlines"][number] | null = null,
  hideSensitive = false,
): WidgetSnapshot {
  return {
    ...emptySnapshot(locale, now, localDate, labels),
    signedIn: true,
    isPro: false,
    freeNextTest: true,
    hideSensitive,
    deadlines: nextTest ? [nextTest] : [],
  };
}

export function serializeSnapshot(s: WidgetSnapshot): string {
  return JSON.stringify(s);
}

export function parseSnapshot(json: string | null | undefined): WidgetSnapshot | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<WidgetSnapshot>;
    return v && v.version === WIDGET_SNAPSHOT_VERSION ? (v as WidgetSnapshot) : null;
  } catch {
    return null;
  }
}
