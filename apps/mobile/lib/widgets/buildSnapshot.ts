/**
 * Builds the widget snapshot from the same local model the Home screen uses (works offline).
 * Pure — unit tested. Privacy redaction happens later in `prepareSnapshot` (hideSensitive).
 */
import type { SubjectRow, TaskRow } from "@syllo/database";
import type { WorkloadDay } from "@syllo/planning-engine";
import { diffDaysLocal } from "@syllo/utils";

import {
  premiumPlaceholderSnapshot,
  WIDGET_SNAPSHOT_VERSION,
  type WidgetLabels,
  type WidgetSnapshot,
  type WidgetSubjectRef,
} from "../../modules/syllo-widgets/src/snapshot";
import type { TimerState, TimerView } from "../focus/timer";
import type { TodayModel } from "../planning/today";
import { displayPriority } from "../tasks/displayPriority";

export interface BuildSnapshotInput {
  now: Date;
  locale: "lv" | "en";
  model: TodayModel;
  subjects: ReadonlyMap<string, SubjectRow>;
  tasks: readonly TaskRow[];
  workload: readonly WorkloadDay[];
  hideSensitive: boolean;
  isPro: boolean;
  focus: { state: TimerState; view: TimerView; taskTitle: string | null } | null;
  labels: WidgetLabels;
  /** Renders engine messages (recommendation) in the student's language. */
  render: (m: { key: string; params?: Record<string, string | number> }) => string;
  dueLabel: (t: Pick<TaskRow, "due_date" | "due_time">) => string;
  weekdayLabel: (date: string) => string;
}

const subjectRef = (subjects: ReadonlyMap<string, SubjectRow>, id: string | null): WidgetSubjectRef | null => {
  const s = id ? subjects.get(id) : undefined;
  return s ? { name: s.short_name ?? s.name, color: s.color } : null;
};

const LEVEL: Record<WorkloadDay["pressure"], WidgetSnapshot["weeklyWorkload"][number]["level"]> = {
  low: "light",
  normal: "moderate",
  high: "heavy",
  overloaded: "overloaded",
};

export function buildWidgetSnapshot(input: BuildSnapshotInput): WidgetSnapshot {
  const { model, subjects, now } = input;
  const s = model.summary;
  const lesson = model.currentLesson ?? model.nextLesson;
  const deadlineTasks = input.tasks
    .filter((t) => (t.status === "todo" || t.status === "in_progress") && t.due_date && t.due_date >= model.date)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!) || (a.due_time ?? "").localeCompare(b.due_time ?? ""));
  const assessmentIds = new Set(model.upcomingAssessments.map((t) => t.id));
  const rec = s.recommendation;
  const toDeadline = (t: TaskRow) => ({
    id: t.id,
    title: t.title,
    subject: subjectRef(subjects, t.subject_id),
    dueDate: t.due_date!,
    kind: (assessmentIds.has(t.id) ? "assessment" : t.task_type === "research_project" || t.task_type === "group_project" ? "project" : t.task_type === "homework" ? "homework" : "other") as WidgetSnapshot["deadlines"][number]["kind"],
    daysLeft: diffDaysLocal(t.due_date!, model.date),
    dueLabel: input.dueLabel(t),
    url: `werloo://tasks/${t.id}`,
  });
  // Free plan: only the Deadlines widget works, and it shows just the next test. No other data leaves the app.
  if (!input.isPro) {
    const next = deadlineTasks.find((t) => assessmentIds.has(t.id));
    return premiumPlaceholderSnapshot(input.locale, now, model.date, input.labels, next ? toDeadline(next) : null, input.hideSensitive);
  }
  const focus = input.focus && (input.focus.state.status === "running" || input.focus.state.status === "break" || input.focus.state.status === "paused") ? input.focus : null;
  return {
    version: WIDGET_SNAPSHOT_VERSION,
    locale: input.locale,
    lastUpdated: now.toISOString(),
    hideSensitive: input.hideSensitive,
    signedIn: true,
    today: {
      date: model.date,
      lessonsCount: model.timeline.filter((i) => i.kind === "lesson").length,
      tasksDue: s.remainingCount,
      tasksCompleted: s.completedCount,
      studyMinutesPlanned: s.plannedMinutesToday,
      studyMinutesDone: Math.max(0, s.plannedMinutesToday - s.remainingMinutes),
      schoolEndsAt: model.timeline.filter((i) => i.kind === "lesson").at(-1)?.end.toISOString() ?? null,
    },
    topPriorities: model.topTasks.map((t) => ({
      id: t.id,
      title: t.title,
      subject: subjectRef(subjects, t.subject_id),
      priority: displayPriority(t, model.date, model.priorityById.get(t.id)?.level) ?? "medium",
      dueDate: t.due_date,
      dueTime: t.due_time ? t.due_time.slice(0, 5) : null,
      isAssessment: assessmentIds.has(t.id),
      dueLabel: input.dueLabel(t),
      url: `werloo://tasks/${t.id}`,
    })),
    nextLesson: lesson
      ? {
          subject: subjectRef(subjects, lesson.subjectId) ?? { name: lesson.title, color: "#7A869C" },
          startsAt: lesson.start.toISOString(),
          endsAt: lesson.end.toISOString(),
          room: lesson.room ?? null,
          url: "werloo://calendar",
        }
      : null,
    deadlines: deadlineTasks.slice(0, 6).map(toDeadline),
    progress: {
      today: s.totalCount ? s.completedCount / s.totalCount : 0,
      week: 0,
      streakDays: 0,
    },
    recommendation: rec ? { text: input.render(rec.message), url: `werloo://focus?taskId=${rec.taskId}` } : null,
    weeklyWorkload: input.workload.slice(0, 7).map((d) => ({ date: d.date, minutes: d.plannedMinutes, level: LEVEL[d.pressure], label: input.weekdayLabel(d.date) })),
    activeFocusSession: focus
      ? {
          mode: focus.state.config?.mode ?? "focus",
          phase: focus.view.segmentKind ?? "focus",
          status: focus.state.status as "running" | "paused" | "break",
          taskTitle: focus.taskTitle,
          endsAt: focus.view.endsAt ? new Date(focus.view.endsAt).toISOString() : null,
          runningSince: focus.state.segment?.runningSince ? new Date(focus.state.segment.runningSince).toISOString() : null,
          elapsedMs: focus.view.elapsedMs,
        }
      : null,
    labels: input.labels,
    completedIds: [],
    isPro: input.isPro,
  };
}
