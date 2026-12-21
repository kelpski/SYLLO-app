/**
 * Automatic study scheduler (deterministic greedy, earliest-deadline-first).
 *
 *  1. Incomplete tasks only (todo / in_progress).
 *  2. Remaining work = estimate × (1 − progress) − minutes already in fixed future sessions.
 *  3. Availability from preferences (study hours, latest finish, sleep, free days, weekends).
 *  4. Protected commitments: fixed events and fixed sessions (locked, manual, in progress)
 *     are subtracted and never moved.
 *  5. Free windows per local day.
 *  6. Prioritise: tasks ordered by work cut-off (earliest deadline first — optimal for meeting
 *     deadlines), ties by the priority engine (level, score) and id; tasks without a deadline
 *     last, by priority. Prerequisites (`dependsOn`) are placed before dependants.
 *  7. Split remaining work into sessions of `minSessionMinutes`…`maxSessionMinutes`
 *     (balanced: 110 min → 40 + 40 + 30), never longer than `breakFrequencyMinutes`.
 *  8. Place sessions with at least `minBreakMinutes` between any two study sessions.
 *  9. Never overlap anything: placement only uses free windows minus every placed session.
 * 10. Respect `maxDailyStudyMinutes` (fixed sessions count too).
 * 11. Buffer before deadlines: a date-only school deadline means "hand in during that school
 *     day", so work is planned to finish by the evening before (minus `deadlineBufferMinutes`);
 *     timed deadlines finish `deadlineBufferMinutes` early. Falls back to the deadline itself
 *     when there is no time otherwise.
 * 12. Test-prep lead time: assessments are spread over `assessmentLeadDays` before the test
 *     (one revision session per day where possible, evenly spaced, ending the day before).
 * 13. Items that cannot be fully placed before their deadline are reported as `unschedulable`
 *     with the shortfall in minutes and a reason; explanations accompany key decisions.
 *
 * Only flexible sessions (auto, unlocked, planned, starting in the future) are movable — they
 * are re-planned and their ids reused where possible. Preferred study periods are tried first
 * within a day, and a final pass orders each day's new sessions by the task-order preference
 * (hard first / easy first) when that keeps every constraint satisfied.
 */
import {
  type Interval,
  type LocalDate,
  addDaysLocal,
  addMinutes,
  ceilToMinutes,
  clampInterval,
  containsInterval,
  diffDaysLocal,
  endOfLocalDayInstant,
  expandInterval,
  instantToLocal,
  intersectInterval,
  intervalMinutes,
  intervalsOverlap,
  localDateTimeToInstant,
  mergeIntervals,
  startOfLocalDayInstant,
  subtractIntervals,
  todayIn,
} from "@syllo/utils";
import type { StudyTimePreference } from "@syllo/types";
import { type DayAvailability, computeAvailability } from "./availability";
import { clampDifficulty, remainingWorkMinutes } from "./durations";
import {
  type PriorityConfig,
  type PriorityResult,
  LEVEL_RANK,
  computePriorities,
  isAssessment,
  taskDeadline,
} from "./priority";
import {
  type EngineEvent,
  type EngineStudySession,
  type EngineTask,
  type Message,
  type ResolvedPreferences,
  type StudyPreferences,
  isActiveTask,
  msg,
  resolvePreferences,
} from "./types";

export interface ScheduleInput {
  now: Date;
  tasks: readonly EngineTask[];
  events: readonly EngineEvent[];
  sessions?: readonly EngineStudySession[];
  preferences: StudyPreferences;
  /** Planning horizon in local days starting today (default 14). */
  horizonDays?: number;
  priorityConfig?: Partial<PriorityConfig>;
  goalSubjectIds?: readonly string[];
  /** Date-only school deadlines: finish by the start of the due day (default) or by its end. */
  dateOnlyDeadlineMode?: "start_of_day" | "end_of_day";
  /** Max sessions of one (non-assessment) task per day before spilling to other days (default 2). */
  maxSessionsPerTaskPerDay?: number;
  /**
   * Keep existing flexible sessions where they are when they are still valid (default true).
   * Makes re-planning stable: only sessions affected by a change move.
   */
  stability?: boolean;
}

export interface PlannedSession {
  id: string;
  taskId: string | null;
  start: Date;
  end: Date;
  minutes: number;
  kind: "work" | "revision";
  /** Preserved from input (locked / manual / in progress); never moved. */
  fixed: boolean;
  /** Created by this run (id not present in the input sessions). */
  isNew: boolean;
  reasons: Message[];
}

export interface UnschedulableItem {
  taskId: string;
  requiredMinutes: number;
  scheduledMinutes: number;
  shortfallMinutes: number;
  deadline: Date | null;
  reason: Message;
}

export interface ScheduleExplanation {
  taskId: string | null;
  message: Message;
}

export interface ScheduleResult {
  /** Fixed future sessions + newly planned flexible sessions, sorted by start. */
  sessions: PlannedSession[];
  unschedulable: UnschedulableItem[];
  explanations: ScheduleExplanation[];
  priorities: PriorityResult[];
  availability: DayAvailability[];
  /** Planned study minutes per local date (fixed + new). */
  dailyMinutes: Record<string, number>;
  /** Ids of input flexible sessions that are no longer part of the plan. */
  removedSessionIds: string[];
}

const PERIOD_RANGES: Record<Exclude<StudyTimePreference, "flexible">, [string, string]> = {
  morning: ["06:00", "12:00"],
  afternoon: ["12:00", "17:00"],
  evening: ["17:00", "21:00"],
  night: ["21:00", "24:00"],
};

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A session is fixed when the student locked it, placed it manually, or it is underway. */
export function isFixedSession(s: EngineStudySession): boolean {
  return s.locked || s.source === "manual" || s.status === "in_progress" || s.status === "completed";
}

/** A fixed session that still occupies time (not missed/skipped). */
function occupiesTime(s: EngineStudySession): boolean {
  return s.status === "planned" || s.status === "in_progress" || s.status === "completed";
}

/** Balanced chunk size: 110 → 40 (then 40, 30); never outside [min, max] unless the remainder is smaller. */
export function chunkSize(remaining: number, min: number, max: number, granularity = 5): number {
  if (remaining <= max) return remaining;
  const n = Math.ceil(remaining / max);
  const size = Math.ceil(remaining / n / granularity) * granularity;
  return Math.min(max, Math.max(min, size));
}

interface Placement {
  start: Date;
  end: Date;
  taskId: string;
  kind: "work" | "revision";
  reasons: Message[];
  /** Id of the existing flexible session whose slot was kept (stability). */
  keepId?: string;
}

interface TaskPlan {
  task: EngineTask;
  priority: PriorityResult | undefined;
  need: number;
  cutoff: Date; // latest end of any session
  notBefore: Date;
  deadline: Date | null;
  assessment: boolean;
  prepStartDate: LocalDate | null;
}

export function generateSchedule(input: ScheduleInput): ScheduleResult {
  const prefs = resolvePreferences(input.preferences);
  const tz = prefs.timezone;
  const now = input.now;
  const gran = prefs.slotGranularityMinutes;
  const nowCut = ceilToMinutes(now, gran);
  const today = todayIn(tz, now);
  const horizonDays = Math.max(1, input.horizonDays ?? 14);
  const lastDate = addDaysLocal(today, horizonDays - 1);
  const horizonEnd = endOfLocalDayInstant(lastDate, tz);
  const mode = input.dateOnlyDeadlineMode ?? "start_of_day";
  const perTaskPerDay = input.maxSessionsPerTaskPerDay ?? 2;
  const sessionsIn = [...(input.sessions ?? [])].sort(byId);

  // --- Step 4: fixed sessions vs movable ones -------------------------------------------
  const fixedFuture = sessionsIn.filter((s) => isFixedSession(s) && occupiesTime(s) && s.end.getTime() > now.getTime());
  const movable = sessionsIn.filter((s) => !isFixedSession(s) && s.status === "planned" && s.start.getTime() >= now.getTime());
  const fixedIntervals = fixedFuture.map((s) => ({ start: s.start, end: s.end }));
  const keepSlots = new Map<string, EngineStudySession[]>();
  if (input.stability ?? true) {
    for (const s of [...movable].sort((a, b) => a.start.getTime() - b.start.getTime() || byId(a, b))) {
      if (!s.taskId) continue;
      const list = keepSlots.get(s.taskId) ?? [];
      list.push(s);
      keepSlots.set(s.taskId, list);
    }
  }

  // --- Steps 3 + 5: availability ----------------------------------------------------------
  const availability = computeAvailability({
    from: today,
    to: lastDate,
    preferences: prefs,
    events: input.events,
    busy: fixedIntervals,
    now,
  });
  const dayByDate = new Map(availability.map((d) => [d.date, d] as const));
  const used = new Map<string, number>(availability.map((d) => [d.date, 0] as const));
  for (const s of fixedFuture) {
    const date = instantToLocal(s.start, tz).date;
    const mins = intervalMinutes({ start: new Date(Math.max(s.start.getTime(), now.getTime())), end: s.end });
    used.set(date, (used.get(date) ?? 0) + mins);
  }

  // occupied study intervals (fixed + placed), used for breaks and overlap prevention
  const occupied: Interval[] = fixedIntervals.map((i) => ({ ...i }));
  const placements: Placement[] = [];
  const explanations: ScheduleExplanation[] = [];
  const unschedulable: UnschedulableItem[] = [];

  // --- Step 6: priorities ------------------------------------------------------------------
  const priorities = computePriorities(input.tasks, { now, timezone: tz }, {
    availability,
    goalSubjectIds: input.goalSubjectIds,
    config: input.priorityConfig,
  });
  const priorityById = new Map(priorities.map((p) => [p.taskId, p] as const));

  // --- Steps 1 + 2: remaining work & cut-offs -------------------------------------------------
  const active = input.tasks.filter(isActiveTask).slice().sort(byId);
  const fixedMinutesByTask = new Map<string, number>();
  for (const s of fixedFuture) {
    if (!s.taskId || s.status === "completed") continue;
    const mins = intervalMinutes({ start: new Date(Math.max(s.start.getTime(), now.getTime())), end: s.end });
    fixedMinutesByTask.set(s.taskId, (fixedMinutesByTask.get(s.taskId) ?? 0) + mins);
  }

  const plans = new Map<string, TaskPlan>();
  for (const task of active) {
    const remaining = remainingWorkMinutes(task);
    const alreadyFixed = fixedMinutesByTask.get(task.id) ?? 0;
    const need = Math.max(0, Math.round(remaining - alreadyFixed));
    if (alreadyFixed > 0) {
      explanations.push({ taskId: task.id, message: msg("scheduler.reason.alreadyPlanned", { minutes: Math.round(alreadyFixed) }) });
    }
    const deadline = taskDeadline(task, tz);
    const assessment = isAssessment(task.type);
    let cutoff: Date;
    if (!deadline) {
      cutoff = horizonEnd;
    } else if (deadline.getTime() <= now.getTime()) {
      cutoff = horizonEnd;
      explanations.push({ taskId: task.id, message: msg("scheduler.reason.overdueAsap") });
    } else {
      const buffer = prefs.deadlineBufferMinutes;
      const minRoom = Math.min(need || prefs.minSessionMinutes, prefs.minSessionMinutes);
      const candidates: Array<{ at: Date; reason: Message }> = [];
      const schoolDateOnly = !task.dueTime && task.type !== "personal" && mode === "start_of_day";
      if (schoolDateOnly) {
        const dayStart = startOfLocalDayInstant(task.dueDate!, tz);
        candidates.push({ at: addMinutes(dayStart, -buffer), reason: msg("scheduler.reason.readyBeforeSchoolDay") });
        candidates.push({ at: dayStart, reason: msg("scheduler.reason.readyBeforeSchoolDay") });
      }
      if (buffer > 0) {
        candidates.push({ at: addMinutes(deadline, -buffer), reason: msg("scheduler.reason.finishBeforeDeadline", { bufferMinutes: buffer }) });
      }
      candidates.push({ at: deadline, reason: msg("scheduler.reason.bufferSkipped") });
      const chosen =
        candidates.find((c) => (c.at.getTime() - nowCut.getTime()) / 60_000 >= minRoom) ?? candidates[candidates.length - 1]!;
      cutoff = chosen.at;
      if (need > 0) explanations.push({ taskId: task.id, message: chosen.reason });
    }
    let prepStartDate: LocalDate | null = null;
    if (assessment && task.dueDate) {
      prepStartDate = addDaysLocal(task.dueDate, -Math.max(1, prefs.assessmentLeadDays));
    }
    plans.set(task.id, {
      task,
      priority: priorityById.get(task.id),
      need,
      cutoff: new Date(Math.min(cutoff.getTime(), horizonEnd.getTime())),
      notBefore: nowCut,
      deadline,
      assessment,
      prepStartDate,
    });
  }

  // --- Step 6b: ordering (EDF, priority tie-breaks, dependencies first) -------------------
  const orderKey = (p: TaskPlan) => ({
    hasDeadline: p.deadline ? 0 : 1,
    // overdue tasks sort by their (past) deadline → first
    cutoff: p.deadline ? (p.deadline.getTime() <= now.getTime() ? p.deadline.getTime() : p.cutoff.getTime()) : Infinity,
    level: p.priority ? LEVEL_RANK[p.priority.level] : 0,
    score: p.priority?.score ?? 0,
  });
  const baseOrder = [...plans.values()].sort((a, b) => {
    const ka = orderKey(a);
    const kb = orderKey(b);
    return (
      ka.hasDeadline - kb.hasDeadline ||
      ka.cutoff - kb.cutoff ||
      kb.level - ka.level ||
      kb.score - ka.score ||
      byId(a.task, b.task)
    );
  });
  const ordered: TaskPlan[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (p: TaskPlan) => {
    if (done.has(p.task.id) || visiting.has(p.task.id)) return; // cycle guard
    visiting.add(p.task.id);
    for (const dep of [...(p.task.dependsOn ?? [])].sort()) {
      const dp = plans.get(dep);
      if (dp) visit(dp);
    }
    visiting.delete(p.task.id);
    done.add(p.task.id);
    ordered.push(p);
  };
  baseOrder.forEach(visit);

  // --- Steps 7–12: placement --------------------------------------------------------------
  const preferredRanges = (date: LocalDate): Interval[] =>
    mergeIntervals(
      prefs.preferredPeriods
        .filter((p): p is Exclude<StudyTimePreference, "flexible"> => p !== "flexible")
        .map((p) => {
          const [s, e] = PERIOD_RANGES[p];
          return {
            start: localDateTimeToInstant(date, s, tz),
            end: localDateTimeToInstant(e === "24:00" ? addDaysLocal(date, 1) : date, e === "24:00" ? "00:00" : e, tz),
          };
        }),
    );

  const sessionsOfTaskOnDay = (taskId: string, date: LocalDate): number =>
    placements.filter((p) => p.taskId === taskId && instantToLocal(p.start, tz).date === date).length;

  const lastEndByTask = new Map<string, number>();

  /** Earliest slot in a day of length in [minLen, maxLen] within [notBefore, cutoff]. */
  const findInDay = (
    day: DayAvailability,
    minLen: number,
    maxLen: number,
    notBefore: Date,
    cutoff: Date,
    occ: readonly Interval[],
  ): { interval: Interval; preferred: boolean } | null => {
    const capLeft = day.capMinutes - (used.get(day.date) ?? 0);
    const upper = Math.min(maxLen, capLeft);
    if (upper < minLen || upper <= 0) return null;
    const blockers = occ.map((o) => expandInterval(o, prefs.minBreakMinutes));
    const bound = { start: notBefore, end: cutoff };
    const free = subtractIntervals(day.windows, blockers)
      .map((w) => clampInterval(w, bound))
      .filter((w): w is Interval => w !== null);
    const pref = preferredRanges(day.date);
    const preferredSegs = pref.length
      ? free.flatMap((w) => pref.map((p) => intersectInterval(w, p)).filter((x): x is Interval => x !== null))
      : [];
    const tryList: Array<{ seg: Interval; preferred: boolean }> = [
      ...mergeIntervals(preferredSegs).map((seg) => ({ seg, preferred: true })),
      ...free.map((seg) => ({ seg, preferred: false })),
    ];
    for (const { seg, preferred } of tryList) {
      const start = ceilToMinutes(seg.start, gran);
      const room = Math.floor((seg.end.getTime() - start.getTime()) / 60_000);
      let len = Math.min(upper, room);
      if (len < upper) len = Math.floor(len / gran) * gran || len;
      if (len >= minLen && len > 0) {
        return { interval: { start, end: addMinutes(start, len) }, preferred };
      }
    }
    return null;
  };

  const idealDayOrder = (days: DayAvailability[], chunkIndex: number, chunkCount: number): DayAvailability[] => {
    const W = days.length;
    if (W === 0) return [];
    const k = Math.max(1, chunkCount);
    const i = Math.min(chunkIndex, k - 1);
    const ideal = W - 1 - Math.floor(((k - 1 - i) * W) / k);
    return days
      .map((d, idx) => ({ d, idx }))
      .sort((a, b) => Math.abs(a.idx - ideal) - Math.abs(b.idx - ideal) || b.idx - a.idx)
      .map((x) => x.d);
  };

  for (const plan of ordered) {
    const { task } = plan;
    if (plan.need <= 0) continue;
    let notBefore = plan.notBefore;
    const deps = (task.dependsOn ?? []).filter((d) => plans.has(d));
    if (deps.length) {
      const depEnd = Math.max(...deps.map((d) => lastEndByTask.get(d) ?? 0));
      if (depEnd > notBefore.getTime()) {
        notBefore = new Date(depEnd);
        explanations.push({ taskId: task.id, message: msg("scheduler.reason.afterDependency", { count: deps.length }) });
      }
    }
    const cutoffDate = instantToLocal(new Date(plan.cutoff.getTime() - 1), tz).date;
    const startDate = instantToLocal(notBefore, tz).date;
    const candidateDays = availability.filter((d) => d.date >= startDate && d.date <= cutoffDate && d.windows.length > 0);
    const kind: "work" | "revision" = plan.assessment ? "revision" : "work";
    const maxS = prefs.maxSessionMinutes;
    const minS = prefs.minSessionMinutes;

    let remaining = plan.need;
    const chunkCount = Math.ceil(plan.need / maxS);
    let placedCount = 0;
    const placedDays = new Set<string>();
    while (remaining > 0) {
      const desired = chunkSize(remaining, minS, maxS, gran);
      const minLen = Math.min(minS, remaining);
      let dayOrders: Array<{ days: DayAvailability[]; perDay: number }>;
      if (plan.assessment && plan.prepStartDate) {
        const windowDays = candidateDays.filter((d) => d.date >= plan.prepStartDate!);
        const earlier = candidateDays.filter((d) => d.date < plan.prepStartDate!).reverse();
        const ideal = idealDayOrder(windowDays, placedCount, chunkCount);
        dayOrders = [
          { days: ideal, perDay: 1 },
          { days: [...ideal, ...earlier], perDay: 1 },
          { days: [...ideal, ...earlier], perDay: Infinity },
        ];
      } else {
        dayOrders = [
          { days: candidateDays, perDay: perTaskPerDay },
          { days: candidateDays, perDay: Infinity },
        ];
      }
      let found: { interval: Interval; preferred: boolean; day: DayAvailability; keepId?: string } | null = null;
      // Stability: try to keep this task's existing flexible slots first.
      const keepPool = keepSlots.get(task.id);
      while (!found && keepPool && keepPool.length) {
        const slot = keepPool.shift()!;
        const len = Math.min(intervalMinutes(slot), remaining);
        if (len < minLen) continue;
        const interval = { start: slot.start, end: addMinutes(slot.start, len) };
        const day = dayByDate.get(instantToLocal(slot.start, tz).date);
        if (!day) continue;
        if (interval.start.getTime() < notBefore.getTime() || interval.end.getTime() > plan.cutoff.getTime()) continue;
        if (!day.windows.some((w) => containsInterval(w, interval))) continue;
        if ((used.get(day.date) ?? 0) + len > day.capMinutes) continue;
        if (occupied.some((o) => intervalsOverlap(expandInterval(o, prefs.minBreakMinutes), interval))) continue;
        found = { interval, preferred: false, day, keepId: slot.id };
      }
      for (const { days, perDay } of found ? [] : dayOrders) {
        for (const day of days) {
          if (perDay !== Infinity && sessionsOfTaskOnDay(task.id, day.date) >= perDay) continue;
          const r = findInDay(day, minLen, desired, notBefore, plan.cutoff, occupied);
          if (r) {
            found = { ...r, day };
            break;
          }
        }
        if (found) break;
      }
      if (!found) break;
      const minutes = intervalMinutes(found.interval);
      const reasons: Message[] = [];
      if (found.preferred) reasons.push(msg("scheduler.session.preferredPeriod"));
      if (plan.assessment) reasons.push(msg("scheduler.session.revision", { index: placedCount + 1, total: Math.max(chunkCount, placedCount + 1) }));
      if (plan.deadline) reasons.push(msg("scheduler.session.beforeDeadline"));
      placements.push({
        start: found.interval.start,
        end: found.interval.end,
        taskId: task.id,
        kind,
        reasons,
        ...(found.keepId ? { keepId: found.keepId } : {}),
      });
      occupied.push(found.interval);
      used.set(found.day.date, (used.get(found.day.date) ?? 0) + minutes);
      placedDays.add(found.day.date);
      lastEndByTask.set(task.id, Math.max(lastEndByTask.get(task.id) ?? 0, found.interval.end.getTime()));
      remaining -= minutes;
      placedCount++;
    }

    const scheduled = plan.need - remaining;
    if (placedCount > 1) {
      explanations.push({ taskId: task.id, message: msg("scheduler.reason.splitIntoSessions", { count: placedCount, minutes: scheduled }) });
    }
    if (plan.assessment && placedDays.size > 1) {
      explanations.push({ taskId: task.id, message: msg("scheduler.reason.spreadBeforeAssessment", { days: placedDays.size }) });
    }
    if (remaining > 0) {
      const deadlineInHorizon = plan.deadline !== null && plan.deadline.getTime() <= horizonEnd.getTime();
      if (!deadlineInHorizon && plan.deadline !== null && plan.deadline.getTime() > now.getTime()) {
        explanations.push({ taskId: task.id, message: msg("scheduler.reason.continuesLater", { minutes: remaining }) });
      } else if (plan.deadline === null) {
        explanations.push({ taskId: task.id, message: msg("scheduler.reason.continuesLater", { minutes: remaining }) });
      } else {
        // Was free window time available but blocked by daily caps?
        const freeIgnoringCaps = candidateDays.reduce((sum, d) => {
          const blockers = occupied.map((o) => expandInterval(o, prefs.minBreakMinutes));
          const free = subtractIntervals(d.windows, blockers)
            .map((w) => clampInterval(w, { start: notBefore, end: plan.cutoff }))
            .filter((w): w is Interval => w !== null);
          return sum + free.reduce((s, w) => s + intervalMinutes(w), 0);
        }, 0);
        const overdue = plan.deadline.getTime() <= now.getTime();
        const reason = overdue
          ? msg("scheduler.unschedulable.noTimeInHorizon", { shortfallMinutes: remaining })
          : freeIgnoringCaps >= Math.min(remaining, minS)
            ? msg("scheduler.unschedulable.dailyLimit", { shortfallMinutes: remaining })
            : msg("scheduler.unschedulable.noTimeBeforeDeadline", { shortfallMinutes: remaining });
        unschedulable.push({
          taskId: task.id,
          requiredMinutes: plan.need,
          scheduledMinutes: scheduled,
          shortfallMinutes: remaining,
          deadline: plan.deadline,
          reason,
        });
      }
    }
  }

  // --- Task-order preference: reorder each day's new sessions if constraints still hold ----
  if (prefs.taskOrder !== "mixed") {
    reorderByDifficulty(placements, {
      tz,
      prefs,
      fixed: fixedIntervals,
      dayByDate,
      plans,
      preferredRanges,
    });
  }

  // --- Assemble output with stable ids -------------------------------------------------------
  const takenIds = new Set(sessionsIn.map((s) => s.id));
  const reusable = new Map<string, string[]>();
  for (const s of [...movable].sort((a, b) => a.start.getTime() - b.start.getTime() || byId(a, b))) {
    if (!s.taskId) continue;
    const list = reusable.get(s.taskId) ?? [];
    list.push(s.id);
    reusable.set(s.taskId, list);
  }
  const reused = new Set<string>();
  for (const p of placements) {
    if (!p.keepId) continue;
    reused.add(p.keepId);
    const pool = reusable.get(p.taskId);
    if (pool) reusable.set(p.taskId, pool.filter((id) => id !== p.keepId));
  }
  const counters = new Map<string, number>();
  const sortedPlacements = [...placements].sort(
    (a, b) => a.start.getTime() - b.start.getTime() || (a.taskId < b.taskId ? -1 : 1),
  );
  const newSessions: PlannedSession[] = sortedPlacements.map((p) => {
    const pool = reusable.get(p.taskId);
    let id: string;
    let isNew = false;
    if (p.keepId) {
      id = p.keepId;
    } else if (pool && pool.length) {
      id = pool.shift()!;
      reused.add(id);
    } else {
      let n = counters.get(p.taskId) ?? 0;
      do {
        n++;
        id = `auto:${p.taskId}:${n}`;
      } while (takenIds.has(id));
      counters.set(p.taskId, n);
      takenIds.add(id);
      isNew = true;
    }
    return {
      id,
      taskId: p.taskId,
      start: p.start,
      end: p.end,
      minutes: intervalMinutes(p),
      kind: p.kind,
      fixed: false,
      isNew,
      reasons: p.reasons,
    };
  });
  const fixedSessions: PlannedSession[] = fixedFuture.map((s) => ({
    id: s.id,
    taskId: s.taskId,
    start: s.start,
    end: s.end,
    minutes: intervalMinutes(s),
    kind: s.kind ?? "work",
    fixed: true,
    isNew: false,
    reasons: [msg("scheduler.session.fixed")],
  }));
  const sessions = [...fixedSessions, ...newSessions].sort(
    (a, b) => a.start.getTime() - b.start.getTime() || byId(a, b),
  );
  const dailyMinutes: Record<string, number> = {};
  for (const s of sessions) {
    const date = instantToLocal(s.start, tz).date;
    dailyMinutes[date] = (dailyMinutes[date] ?? 0) + s.minutes;
  }
  const removedSessionIds = movable.filter((s) => !reused.has(s.id)).map((s) => s.id).sort();

  return {
    sessions,
    unschedulable: unschedulable.sort((a, b) => byId({ id: a.taskId }, { id: b.taskId })),
    explanations,
    priorities,
    availability,
    dailyMinutes,
    removedSessionIds,
  };
}

interface ReorderCtx {
  tz: string;
  prefs: ResolvedPreferences;
  fixed: Interval[];
  dayByDate: Map<string, DayAvailability>;
  plans: Map<string, TaskPlan>;
  preferredRanges: (date: LocalDate) => Interval[];
}

/**
 * Re-lays each day's new sessions in difficulty order (hard first / easy first). The new layout
 * is accepted only if every session still fits its window, its task's cut-off, dependency
 * order, breaks and overlap rules; otherwise the day keeps the original layout.
 */
function reorderByDifficulty(placements: Placement[], ctx: ReorderCtx): void {
  const { tz, prefs } = ctx;
  const byDay = new Map<string, Placement[]>();
  for (const p of placements) {
    const d = instantToLocal(p.start, tz).date;
    const list = byDay.get(d) ?? [];
    list.push(p);
    byDay.set(d, list);
  }
  const sign = prefs.taskOrder === "hard_first" ? -1 : 1;
  const difficultyOf = (p: Placement) => clampDifficulty(ctx.plans.get(p.taskId)?.task.difficulty);
  for (const [date, list] of [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (list.length < 2 || list.some((p) => p.keepId)) continue;
    const day = ctx.dayByDate.get(date as LocalDate);
    if (!day) continue;
    const original = [...list].sort((a, b) => a.start.getTime() - b.start.getTime());
    const desired = [...original].sort(
      (a, b) => sign * (difficultyOf(a) - difficultyOf(b)) || a.start.getTime() - b.start.getTime(),
    );
    if (desired.every((p, i) => p === original[i])) continue;
    // Occupied by everything except this day's movable sessions
    const others = placements.filter((p) => !list.includes(p)).map((p) => ({ start: p.start, end: p.end }));
    const occ: Interval[] = [...ctx.fixed, ...others];
    // Keep it simple and safe: skip days where a session depends on another one that day.
    const dayTaskIds = new Set(list.map((p) => p.taskId));
    if (list.some((p) => (ctx.plans.get(p.taskId)?.task.dependsOn ?? []).some((d) => dayTaskIds.has(d)))) continue;
    const relaid: Array<{ p: Placement; start: Date; end: Date }> = [];
    let ok = true;
    for (const p of desired) {
      const plan = ctx.plans.get(p.taskId)!;
      const len = intervalMinutes(p);
      const depEnds = (plan.task.dependsOn ?? []).flatMap((d) =>
        placements.filter((x) => x.taskId === d).map((x) => x.end.getTime()),
      );
      // never earlier than the day's original first session (keeps preferred-period placement)
      const depEnd = Math.max(plan.notBefore.getTime(), original[0]!.start.getTime(), ...depEnds);
      const blockers = occ.map((o) => expandInterval(o, prefs.minBreakMinutes));
      const free = subtractIntervals(day.windows, blockers)
        .map((w) => clampInterval(w, { start: new Date(depEnd), end: plan.cutoff }))
        .filter((w): w is Interval => w !== null);
      const seg = free.find((w) => {
        const s = ceilToMinutes(w.start, prefs.slotGranularityMinutes);
        return (w.end.getTime() - s.getTime()) / 60_000 >= len;
      });
      if (!seg) {
        ok = false;
        break;
      }
      const start = ceilToMinutes(seg.start, prefs.slotGranularityMinutes);
      const end = addMinutes(start, len);
      relaid.push({ p, start, end });
      occ.push({ start, end });
    }
    if (!ok) continue;
    const pref = ctx.preferredRanges(date as LocalDate);
    for (const r of relaid) {
      r.p.start = r.start;
      r.p.end = r.end;
      const inPreferred = pref.some((x) => x.start.getTime() <= r.start.getTime() && x.end.getTime() >= r.end.getTime());
      r.p.reasons = r.p.reasons.filter((m) => m.key !== "scheduler.session.preferredPeriod");
      if (inPreferred) r.p.reasons.unshift(msg("scheduler.session.preferredPeriod"));
      r.p.reasons.push(msg("scheduler.session.taskOrder", { order: prefs.taskOrder }));
    }
  }
}

/** Days between today and a date (helper for explanations). */
export function daysUntil(date: LocalDate | string, now: Date, timezone: string): number {
  return diffDaysLocal(date, todayIn(timezone, now));
}
