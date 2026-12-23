/**
 * Home-screen model computed LOCALLY with `@syllo/planning-engine` (works offline, identical to
 * the server's deterministic engine): priorities, daily summary with predicted finish,
 * recommendation, next lesson, upcoming assessments and today's timeline.
 */
import type { StudySessionRow, TaskRow, TaskSubtaskRow } from "@syllo/database";
import {
  buildDailySummary,
  computePriorities,
  type DailySummary,
  type PriorityResult,
  type StudyPreferences,
} from "@syllo/planning-engine";
import { ASSESSMENT_TASK_TYPES } from "@syllo/types";
import { addDaysLocal, todayIn } from "@syllo/utils";

import { itemsToEngineEvents, sessionToEngine, taskToEngine, type CalendarItem } from "./mappers";

export interface TodayInput {
  now: Date;
  timeZone: string;
  tasks: readonly TaskRow[];
  subtasksByTask: ReadonlyMap<string, readonly TaskSubtaskRow[]>;
  sessions: readonly StudySessionRow[];
  /** Calendar items covering at least today (lessons, events, sessions, deadlines). */
  items: readonly CalendarItem[];
  preferences: StudyPreferences;
}

export interface TodayModel {
  date: string;
  summary: DailySummary;
  priorities: PriorityResult[];
  priorityById: Map<string, PriorityResult>;
  /** Active tasks, highest priority first (max 5). */
  topTasks: TaskRow[];
  currentLesson: CalendarItem | null;
  nextLesson: CalendarItem | null;
  upcomingAssessments: TaskRow[];
  timeline: CalendarItem[];
  allDone: boolean;
  completedToday: number;
}

export const isAssessmentTask = (t: Pick<TaskRow, "task_type">) => (ASSESSMENT_TASK_TYPES as readonly string[]).includes(t.task_type);

export function buildTodayModel(input: TodayInput): TodayModel {
  const { now, timeZone } = input;
  const date = todayIn(timeZone, now);
  const engineTasks = input.tasks.map((t) => taskToEngine(t, input.subtasksByTask.get(t.id) ?? []));
  const priorities = computePriorities(engineTasks, { now, timezone: timeZone });
  const priorityById = new Map(priorities.map((p) => [p.taskId, p] as const));
  const todayItems = input.items.filter((i) => todayIn(timeZone, i.start) === date || (i.start < now && i.end > now));
  const summary = buildDailySummary({
    now,
    tasks: engineTasks,
    sessions: input.sessions.filter((s) => !s.deleted_at).map(sessionToEngine),
    events: itemsToEngineEvents(input.items),
    preferences: input.preferences,
    priorities,
  });
  const active = input.tasks.filter((t) => t.status === "todo" || t.status === "in_progress");
  const rank = new Map(priorities.map((p, i) => [p.taskId, i] as const));
  const topTasks = [...active]
    .filter((t) => rank.has(t.id))
    .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    .slice(0, 5);
  const lessons = todayItems.filter((i) => i.kind === "lesson");
  const currentLesson = lessons.find((l) => l.start <= now && l.end > now) ?? null;
  const nextLesson = lessons.find((l) => l.start > now) ?? null;
  const horizon = addDaysLocal(date, 14);
  const upcomingAssessments = active
    .filter((t) => isAssessmentTask(t) && t.due_date && t.due_date >= date && t.due_date <= horizon)
    .sort((a, b) => (a.due_date! < b.due_date! ? -1 : a.due_date! > b.due_date! ? 1 : 0));
  const completedToday = input.tasks.filter(
    (t) => t.status === "completed" && t.completed_at && todayIn(timeZone, new Date(t.completed_at)) === date,
  ).length;
  const overdueOrToday = active.filter((t) => t.due_date !== null && t.due_date <= date).length;
  return {
    date,
    summary,
    priorities,
    priorityById,
    topTasks,
    currentLesson,
    nextLesson,
    upcomingAssessments,
    timeline: todayItems.filter((i) => i.kind !== "deadline" || !i.allDay),
    allDone: summary.nextAction.kind === "all_done" && overdueOrToday === 0,
    completedToday,
  };
}
