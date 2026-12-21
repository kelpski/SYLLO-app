/**
 * Recovery mode ("I'm behind"): triage overdue and upcoming work into a realistic plan.
 *
 * Triage rules (in order):
 * - overdue > `longOverdueDays` (3) → `ask_teacher` (recovery.reason.longOverdue)
 * - overdue and still not fully schedulable within the horizon → `ask_teacher`
 *   (recovery.reason.askForExtension)
 * - overdue with ≤ 30 min left → `do_now` (recovery.reason.overdueQuickWin)
 * - overdue otherwise → `schedule` (recovery.reason.overdueSchedule)
 * - due within the horizon and fits → `schedule` (recovery.reason.upcoming); doesn't fit →
 *   `ask_teacher` (recovery.reason.askForExtension)
 * - no deadline and not high/critical → `defer` (recovery.reason.deferNoDeadline); these are
 *   left out of the recovery schedule so the plan stays realistic.
 * The plan itself is produced by the regular scheduler (same constraints, no overlaps).
 */
import { addDaysLocal, diffDaysLocal, endOfLocalDayInstant, todayIn } from "@syllo/utils";
import { remainingWorkMinutes } from "./durations";
import { type PriorityConfig, LEVEL_RANK, taskDeadline } from "./priority";
import { type ScheduleResult, generateSchedule } from "./scheduler";
import {
  type EngineEvent,
  type EngineStudySession,
  type EngineTask,
  type Message,
  type StudyPreferences,
  isActiveTask,
  msg,
} from "./types";

export type TriageAction = "do_now" | "schedule" | "ask_teacher" | "defer";

export interface TriageItem {
  taskId: string;
  action: TriageAction;
  reason: Message;
  remainingMinutes: number;
  daysOverdue: number | null;
}

export interface RecoveryInput {
  now: Date;
  tasks: readonly EngineTask[];
  events: readonly EngineEvent[];
  sessions?: readonly EngineStudySession[];
  preferences: StudyPreferences;
  horizonDays?: number;
  longOverdueDays?: number;
  priorityConfig?: Partial<PriorityConfig>;
}

export interface RecoveryPlan {
  triage: TriageItem[];
  /** Items to clarify with the teacher (new deadline / extension). */
  needsClarification: TriageItem[];
  schedule: ScheduleResult;
  overdueCount: number;
  upcomingCount: number;
  totalMinutes: number;
  summary: Message;
}

const ACTION_ORDER: Record<TriageAction, number> = { do_now: 0, ask_teacher: 1, schedule: 2, defer: 3 };

export function buildRecoveryPlan(input: RecoveryInput): RecoveryPlan {
  const tz = input.preferences.timezone;
  const horizon = input.horizonDays ?? 7;
  const longOverdue = input.longOverdueDays ?? 3;
  const today = todayIn(tz, input.now);
  const horizonEnd = endOfLocalDayInstant(addDaysLocal(today, horizon - 1), tz);
  const active = input.tasks.filter(isActiveTask);

  // First pass: schedule everything except deferrable no-deadline work.
  const firstSchedule = generateSchedule({
    now: input.now,
    tasks: input.tasks,
    events: input.events,
    sessions: input.sessions,
    preferences: input.preferences,
    horizonDays: horizon,
    priorityConfig: input.priorityConfig,
  });
  const priorityById = new Map(firstSchedule.priorities.map((p) => [p.taskId, p] as const));
  const deferIds = new Set(
    active
      .filter((t) => !t.dueDate)
      .filter((t) => {
        const p = priorityById.get(t.id);
        return !p || LEVEL_RANK[p.level] < LEVEL_RANK.high;
      })
      .map((t) => t.id),
  );
  const schedule = deferIds.size
    ? generateSchedule({
        now: input.now,
        tasks: input.tasks.filter((t) => !deferIds.has(t.id)),
        events: input.events,
        sessions: input.sessions,
        preferences: input.preferences,
        horizonDays: horizon,
        priorityConfig: input.priorityConfig,
      })
    : firstSchedule;
  const shortfall = new Map(schedule.unschedulable.map((u) => [u.taskId, u.shortfallMinutes] as const));

  const triage: TriageItem[] = [];
  for (const t of active) {
    const remaining = remainingWorkMinutes(t);
    const deadline = taskDeadline(t, tz);
    const overdue = deadline !== null && deadline.getTime() <= input.now.getTime();
    const daysOverdue = overdue ? Math.max(0, diffDaysLocal(today, t.dueDate!)) : null;
    let action: TriageAction;
    let reason: Message;
    if (deferIds.has(t.id)) {
      action = "defer";
      reason = msg("recovery.reason.deferNoDeadline");
    } else if (overdue && daysOverdue! > longOverdue) {
      action = "ask_teacher";
      reason = msg("recovery.reason.longOverdue", { days: daysOverdue! });
    } else if (shortfall.has(t.id)) {
      action = "ask_teacher";
      reason = msg("recovery.reason.askForExtension", { shortfallMinutes: shortfall.get(t.id)! });
    } else if (overdue && remaining <= 30) {
      action = "do_now";
      reason = msg("recovery.reason.overdueQuickWin", { minutes: remaining });
    } else if (overdue) {
      action = "schedule";
      reason = msg("recovery.reason.overdueSchedule", { days: daysOverdue! });
    } else if (deadline && deadline.getTime() <= horizonEnd.getTime()) {
      action = "schedule";
      reason = msg("recovery.reason.upcoming", { days: diffDaysLocal(t.dueDate!, today) });
    } else {
      continue; // later work is not part of recovery triage
    }
    triage.push({ taskId: t.id, action, reason, remainingMinutes: remaining, daysOverdue });
  }
  triage.sort(
    (a, b) =>
      ACTION_ORDER[a.action] - ACTION_ORDER[b.action] ||
      (b.daysOverdue ?? -1) - (a.daysOverdue ?? -1) ||
      (a.taskId < b.taskId ? -1 : 1),
  );
  const overdueCount = triage.filter((x) => x.daysOverdue !== null).length;
  const upcomingCount = triage.filter((x) => x.daysOverdue === null && x.action !== "defer").length;
  const totalMinutes = triage.filter((x) => x.action !== "defer").reduce((s, x) => s + x.remainingMinutes, 0);
  return {
    triage,
    needsClarification: triage.filter((x) => x.action === "ask_teacher"),
    schedule,
    overdueCount,
    upcomingCount,
    totalMinutes,
    summary: msg("recovery.summary", { overdueCount, upcomingCount, totalMinutes, days: horizon }),
  };
}
