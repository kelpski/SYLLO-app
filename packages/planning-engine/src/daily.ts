/**
 * Daily summary for the home screen / widgets / evening summary.
 *
 * "Today's tasks" = active tasks due today or with a study session today, plus tasks
 * completed today. Progress % = completed / total of those (by count). The predicted finish
 * uses {@link predictFinishTime} on the remaining work of today's tasks.
 *
 * Next recommended action (first that applies):
 *  1. a session in progress → `continue_session`
 *  2. a planned session starting within 15 minutes → `start_session`
 *  3. the highest-priority remaining task of today → `do_task`
 *  4. nothing left → `all_done`
 * Recommendation card: if a blocking event (training, lesson, appointment …) starts later
 * today with ≥ 15 free minutes before it, suggest a task that fits that gap ("You have 45
 * minutes before training — do biology now"); otherwise suggest using the current free window.
 */
import { endOfLocalDayInstant, instantToLocal, minutesBetween, startOfLocalDayInstant, todayIn } from "@syllo/utils";
import { computeAvailability, eventBlocksStudy } from "./availability";
import { remainingWorkMinutes } from "./durations";
import { type FinishPrediction, predictFinishTime } from "./freeTime";
import { type PriorityResult, computePriorities } from "./priority";
import { recommendForFreeTime } from "./quickAvailability";
import {
  type EngineEvent,
  type EngineStudySession,
  type EngineTask,
  type Message,
  type StudyPreferences,
  isActiveTask,
  msg,
  resolvePreferences,
} from "./types";

export interface DailySummaryInput {
  now: Date;
  tasks: readonly EngineTask[];
  sessions: readonly EngineStudySession[];
  events: readonly EngineEvent[];
  preferences: StudyPreferences;
  priorities?: readonly PriorityResult[];
}

export type NextActionKind = "continue_session" | "start_session" | "do_task" | "all_done";

export interface NextAction {
  kind: NextActionKind;
  taskId: string | null;
  sessionId: string | null;
  message: Message;
}

export interface RecommendationCard {
  taskId: string;
  minutes: number;
  eventId: string | null;
  message: Message;
}

export interface DailySummary {
  date: string;
  totalCount: number;
  completedCount: number;
  remainingCount: number;
  remainingMinutes: number;
  plannedMinutesToday: number;
  progressPercent: number;
  prediction: FinishPrediction;
  nextAction: NextAction;
  recommendation: RecommendationCard | null;
  headline: Message;
}

export function buildDailySummary(input: DailySummaryInput): DailySummary {
  const prefs = resolvePreferences(input.preferences);
  const tz = prefs.timezone;
  const now = input.now;
  const today = todayIn(tz, now);
  const dayStart = startOfLocalDayInstant(today, tz).getTime();
  const dayEnd = endOfLocalDayInstant(today, tz).getTime();
  const inToday = (d: Date) => d.getTime() >= dayStart && d.getTime() < dayEnd;

  const sessionsToday = input.sessions.filter((s) => inToday(s.start));
  const sessionTaskIds = new Set(sessionsToday.filter((s) => s.status !== "skipped").map((s) => s.taskId).filter(Boolean) as string[]);
  const todays = input.tasks.filter(
    (t) =>
      (isActiveTask(t) && (t.dueDate === today || sessionTaskIds.has(t.id))) ||
      (t.status === "completed" && t.completedAt && inToday(t.completedAt)),
  );
  const remaining = todays.filter(isActiveTask);
  const completedCount = todays.length - remaining.length;
  const remainingMinutes = remaining.reduce((s, t) => s + remainingWorkMinutes(t), 0);
  const plannedMinutesToday = sessionsToday
    .filter((s) => s.status === "planned" || s.status === "in_progress" || s.status === "completed")
    .reduce((s, x) => s + minutesBetween(x.start, x.end), 0);

  const fixedBusy = input.sessions
    .filter((s) => (s.locked || s.source === "manual") && s.status === "planned" && s.taskId && !remaining.some((t) => t.id === s.taskId))
    .map((s) => ({ start: s.start, end: s.end }));
  const prediction = predictFinishTime({ now, tasks: remaining, events: input.events, preferences: prefs, busy: fixedBusy });

  const priorities = input.priorities ?? computePriorities(input.tasks, { now, timezone: tz });
  const rank = new Map(priorities.map((p, i) => [p.taskId, i] as const));
  const remainingByPriority = [...remaining].sort(
    (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || (a.id < b.id ? -1 : 1),
  );

  let nextAction: NextAction;
  const running = input.sessions.find((s) => s.status === "in_progress");
  const upcoming = input.sessions
    .filter((s) => s.status === "planned" && s.start.getTime() >= now.getTime() - 5 * 60_000 && s.start.getTime() <= now.getTime() + 15 * 60_000)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || (a.id < b.id ? -1 : 1))[0];
  if (running) {
    nextAction = { kind: "continue_session", taskId: running.taskId, sessionId: running.id, message: msg("daily.next.continueSession", { taskId: running.taskId ?? "" }) };
  } else if (upcoming) {
    nextAction = {
      kind: "start_session",
      taskId: upcoming.taskId,
      sessionId: upcoming.id,
      message: msg("daily.next.startSession", { taskId: upcoming.taskId ?? "", time: instantToLocal(upcoming.start, tz).time }),
    };
  } else if (remainingByPriority[0]) {
    const t = remainingByPriority[0];
    nextAction = { kind: "do_task", taskId: t.id, sessionId: null, message: msg("daily.next.doTask", { taskId: t.id, minutes: remainingWorkMinutes(t) }) };
  } else {
    nextAction = { kind: "all_done", taskId: null, sessionId: null, message: msg("daily.next.allDone") };
  }

  // Recommendation card
  let recommendation: RecommendationCard | null = null;
  const candidatesForCard = input.tasks.filter(isActiveTask);
  const nextEvent = input.events
    .filter((e) => eventBlocksStudy(e) && e.type !== "sleep" && e.start.getTime() > now.getTime() && e.start.getTime() < dayEnd)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || (a.id < b.id ? -1 : 1))[0];
  const busyNow = input.events.some((e) => eventBlocksStudy(e) && e.start.getTime() <= now.getTime() && e.end.getTime() > now.getTime());
  if (!busyNow && !running && candidatesForCard.length) {
    let gap: number | null = null;
    if (nextEvent) gap = Math.floor(minutesBetween(now, nextEvent.start));
    if (gap === null) {
      const [day] = computeAvailability({ from: today, to: today, preferences: prefs, events: input.events, now });
      const current = day?.windows.find((w) => w.start.getTime() <= now.getTime() + 5 * 60_000 && w.end.getTime() > now.getTime());
      if (current) gap = Math.floor(minutesBetween(now, current.end));
    }
    if (gap !== null && gap >= 15) {
      const recs = recommendForFreeTime({ freeMinutes: gap, tasks: candidatesForCard, now, timezone: tz, priorities, maxRecommendations: 1 });
      const r = recs[0];
      if (r) {
        recommendation = {
          taskId: r.taskId,
          minutes: r.minutes,
          eventId: nextEvent?.id ?? null,
          message: nextEvent
            ? msg("daily.recommendation.beforeEvent", { minutes: gap, taskId: r.taskId, eventType: nextEvent.type, eventId: nextEvent.id })
            : msg("daily.recommendation.freeNow", { minutes: gap, taskId: r.taskId }),
        };
      }
    }
  }

  const total = todays.length;
  const progressPercent = total === 0 ? 100 : Math.round((completedCount / total) * 100);
  const headline =
    total === 0
      ? msg("daily.headline.nothingDue")
      : remaining.length === 0
        ? msg("daily.headline.allDone", { count: completedCount })
        : msg("daily.headline.progress", { completed: completedCount, total, remainingMinutes });

  return {
    date: today,
    totalCount: total,
    completedCount,
    remainingCount: remaining.length,
    remainingMinutes,
    plannedMinutesToday: Math.round(plannedMinutesToday),
    progressPercent,
    prediction,
    nextAction,
    recommendation,
    headline,
  };
}
