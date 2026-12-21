/**
 * Priority engine — deterministic, explainable, configurable. See README.md for the model.
 *
 * score = 100 × Σ(wᵢ · vᵢ) / Σwᵢ, every factor vᵢ ∈ [0, 1]:
 * - deadlineUrgency   v = 2^(−daysLeft / halfLifeDays)   (1 when due/overdue, 0 without deadline)
 * - timePressure      v = clamp((remaining / available) / pressureSaturation, 0, 1)
 * - academicImportance v = type base (exam 1.0 … reading 0.35), averaged with `importance` 1..5
 * - difficulty        v = (difficulty − 1) / 4 (unknown → 0.5)
 * - preparationProgress v = 1 − progressFraction (not started → 1)
 * - personalGoals     v = goalRelevance, or 1 if the subject is in the student's goals
 *
 * Level from thresholds (critical ≥ 70, high ≥ 45, medium ≥ 25, else low), then the explicit
 * rules, in order: no deadline → capped at MEDIUM; overdue → CRITICAL; remaining work cannot
 * fit in the available study time before the deadline → CRITICAL ("doesNotFit"); a manual
 * override wins over everything (and the explanation says so). Completed/archived tasks are
 * excluded (`null`). Priority never depends on whether sessions are scheduled.
 */
import { ASSESSMENT_TASK_TYPES, type PriorityLevel, type TaskStatus, type TaskType } from "@syllo/types";
import { deadlineInstant, diffDaysLocal, todayIn } from "@syllo/utils";
import { clampDifficulty, progressFraction, remainingWorkMinutes } from "./durations";
import { type DayAvailability, studyCapacityBetween } from "./availability";
import { type EngineTask, type Message, isActiveTask, msg } from "./types";

export type PriorityFactorName =
  | "deadlineUrgency"
  | "timePressure"
  | "academicImportance"
  | "difficulty"
  | "preparationProgress"
  | "personalGoals";

export type PriorityWeights = Record<PriorityFactorName, number>;

export const FACTOR_ORDER: readonly PriorityFactorName[] = [
  "deadlineUrgency",
  "timePressure",
  "academicImportance",
  "difficulty",
  "preparationProgress",
  "personalGoals",
];

export interface PriorityConfig {
  weights: PriorityWeights;
  /** Minimum score for each level. */
  thresholds: { critical: number; high: number; medium: number };
  /** Urgency halves every N days before the deadline. */
  urgencyHalfLifeDays: number;
  /** remaining/available ratio at which time pressure saturates to 1. */
  pressureSaturation: number;
  /** Highest automatic level for tasks without a deadline. */
  noDeadlineCap: PriorityLevel;
  /** Study minutes per day assumed when no availability data is supplied. */
  fallbackDailyStudyMinutes: number;
  /** Due time for date-only deadlines. */
  defaultDueTime: string;
  typeImportance: Record<TaskType, number>;
}

export const DEFAULT_TYPE_IMPORTANCE: Record<TaskType, number> = {
  exam: 1,
  summative_assessment: 0.9,
  test: 0.85,
  research_project: 0.75,
  presentation: 0.7,
  group_project: 0.7,
  practical_work: 0.6,
  formative_assessment: 0.55,
  assignment: 0.5,
  homework: 0.45,
  revision: 0.4,
  custom: 0.4,
  reading: 0.35,
  personal: 0.3,
};

export const DEFAULT_PRIORITY_CONFIG: PriorityConfig = {
  weights: {
    deadlineUrgency: 0.3,
    timePressure: 0.25,
    academicImportance: 0.2,
    difficulty: 0.1,
    preparationProgress: 0.1,
    personalGoals: 0.05,
  },
  thresholds: { critical: 70, high: 45, medium: 25 },
  urgencyHalfLifeDays: 3,
  pressureSaturation: 0.8,
  noDeadlineCap: "medium",
  fallbackDailyStudyMinutes: 120,
  defaultDueTime: "23:59",
  typeImportance: DEFAULT_TYPE_IMPORTANCE,
};

export function resolvePriorityConfig(partial?: Partial<PriorityConfig>): PriorityConfig {
  return {
    ...DEFAULT_PRIORITY_CONFIG,
    ...partial,
    weights: { ...DEFAULT_PRIORITY_CONFIG.weights, ...partial?.weights },
    thresholds: { ...DEFAULT_PRIORITY_CONFIG.thresholds, ...partial?.thresholds },
    typeImportance: { ...DEFAULT_PRIORITY_CONFIG.typeImportance, ...partial?.typeImportance },
  };
}

export const LEVEL_RANK: Record<PriorityLevel, number> = { critical: 3, high: 2, medium: 1, low: 0 };

export function isAssessment(type: TaskType): boolean {
  return ASSESSMENT_TASK_TYPES.includes(type);
}

export interface PriorityContext {
  now: Date;
  timezone: string;
  /** Free study minutes between `now` and the deadline. Falls back to a per-day assumption. */
  availableMinutes?: number | null;
  /** Minutes of other work competing for the same time (e.g. tasks due earlier). */
  competingMinutes?: number;
  /** Subjects the student set personal goals for. */
  goalSubjectIds?: readonly string[];
  /** Status of other tasks (for dependency checks). */
  taskStatusById?: Readonly<Record<string, TaskStatus>>;
  /** Override for the remaining work (defaults to `remainingWorkMinutes(task)`). */
  remainingMinutes?: number;
}

export interface PriorityFactor {
  name: PriorityFactorName;
  /** Normalised value 0..1. */
  value: number;
  /** Normalised weight (weights sum to 1). */
  weight: number;
  /** value × weight × 100 — points this factor adds to the score. */
  contribution: number;
}

export interface PriorityResult {
  taskId: string;
  score: number;
  level: PriorityLevel;
  /** Level before the manual override (same as `level` when not overridden). */
  computedLevel: PriorityLevel;
  factors: PriorityFactor[];
  reasons: Message[];
  isOverdue: boolean;
  fitsInAvailableTime: boolean;
  isManual: boolean;
  isBlocked: boolean;
  blockedBy: string[];
  remainingMinutes: number;
  availableMinutes: number | null;
  deadline: Date | null;
}

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const round1 = (n: number): number => Math.round(n * 10) / 10;

export function levelFromScore(score: number, thresholds: PriorityConfig["thresholds"]): PriorityLevel {
  if (score >= thresholds.critical) return "critical";
  if (score >= thresholds.high) return "high";
  if (score >= thresholds.medium) return "medium";
  return "low";
}

export function taskDeadline(task: EngineTask, timezone: string, defaultDueTime = "23:59"): Date | null {
  return task.dueDate ? deadlineInstant(task.dueDate, task.dueTime ?? null, timezone, defaultDueTime) : null;
}

export function urgencyValue(hoursLeft: number | null, halfLifeDays: number): number {
  if (hoursLeft === null) return 0;
  if (hoursLeft <= 0) return 1;
  return clamp01(Math.pow(2, -hoursLeft / 24 / halfLifeDays));
}

export function importanceValue(task: EngineTask, config: PriorityConfig): number {
  const base = config.typeImportance[task.type] ?? 0.4;
  if (task.importance === null || task.importance === undefined) return base;
  const explicit = clamp01((Math.min(5, Math.max(1, task.importance)) - 1) / 4);
  return clamp01((base + explicit) / 2);
}

export function computePriority(
  task: EngineTask,
  ctx: PriorityContext,
  partialConfig?: Partial<PriorityConfig>,
): PriorityResult | null {
  if (!isActiveTask(task)) return null;
  const config = resolvePriorityConfig(partialConfig);
  const deadline = taskDeadline(task, ctx.timezone, config.defaultDueTime);
  const hoursLeft = deadline ? (deadline.getTime() - ctx.now.getTime()) / 3_600_000 : null;
  const isOverdue = hoursLeft !== null && hoursLeft <= 0;
  const remaining = ctx.remainingMinutes ?? remainingWorkMinutes(task);
  const progress = progressFraction(task);

  let available: number | null = null;
  if (deadline) {
    const raw =
      ctx.availableMinutes ?? Math.max(0, (hoursLeft! / 24) * config.fallbackDailyStudyMinutes);
    available = Math.max(0, Math.round(raw - (ctx.competingMinutes ?? 0)));
  }
  const fits = deadline ? !isOverdue && remaining <= (available ?? 0) : true;

  const values: Record<PriorityFactorName, number> = {
    deadlineUrgency: urgencyValue(hoursLeft, config.urgencyHalfLifeDays),
    timePressure: !deadline
      ? 0
      : available! <= 0
        ? 1
        : clamp01(remaining / available! / config.pressureSaturation),
    academicImportance: importanceValue(task, config),
    difficulty: task.difficulty === null || task.difficulty === undefined ? 0.5 : (clampDifficulty(task.difficulty) - 1) / 4,
    preparationProgress: clamp01(1 - progress),
    personalGoals: clamp01(
      Math.max(task.goalRelevance ?? 0, task.subjectId && ctx.goalSubjectIds?.includes(task.subjectId) ? 1 : 0),
    ),
  };
  const weightSum = FACTOR_ORDER.reduce((s, n) => s + Math.max(0, config.weights[n]), 0) || 1;
  const factors: PriorityFactor[] = FACTOR_ORDER.map((name) => {
    const weight = Math.max(0, config.weights[name]) / weightSum;
    return {
      name,
      value: Math.round(values[name] * 1000) / 1000,
      weight: Math.round(weight * 1000) / 1000,
      contribution: round1(values[name] * weight * 100),
    };
  });
  const score = round1(FACTOR_ORDER.reduce((s, n) => s + (values[n] * Math.max(0, config.weights[n])) / weightSum, 0) * 100);

  let computedLevel = levelFromScore(score, config.thresholds);
  const reasons: Message[] = [];
  const today = todayIn(ctx.timezone, ctx.now);
  const assessment = isAssessment(task.type);

  if (isOverdue) {
    computedLevel = "critical";
    reasons.push(msg("priority.reason.overdue", { days: Math.max(0, diffDaysLocal(today, task.dueDate!)) }));
  } else if (deadline && !fits) {
    computedLevel = "critical";
    reasons.push(msg("priority.reason.doesNotFit", { neededMinutes: remaining, availableMinutes: available ?? 0 }));
  }

  if (deadline && !isOverdue) {
    const days = diffDaysLocal(task.dueDate!, today);
    const prefix = assessment ? "priority.reason.assessment" : "priority.reason.due";
    if (days <= 0) reasons.push(msg(`${prefix}Today`));
    else if (days === 1) reasons.push(msg(`${prefix}Tomorrow`));
    else reasons.push(msg(`${prefix}InDays`, { days }));
  } else if (!deadline) {
    reasons.push(msg("priority.reason.noDeadline"));
  }

  if (remaining > 0) reasons.push(msg("priority.reason.needsMinutes", { minutes: remaining }));
  if (deadline && fits && available && remaining / available >= 0.5) {
    reasons.push(msg("priority.reason.tightOnTime", { percent: Math.round((remaining / available) * 100) }));
  }
  if (values.academicImportance >= 0.75) reasons.push(msg("priority.reason.highImportance"));
  if (task.difficulty !== null && task.difficulty !== undefined && clampDifficulty(task.difficulty) >= 4) {
    reasons.push(msg("priority.reason.difficult"));
  }
  if (progress <= 0) reasons.push(msg("priority.reason.notStarted"));
  else if (progress < 1) reasons.push(msg("priority.reason.partlyDone", { percent: Math.round(progress * 100) }));
  if (values.personalGoals > 0) reasons.push(msg("priority.reason.personalGoal"));

  if (!deadline && LEVEL_RANK[computedLevel] > LEVEL_RANK[config.noDeadlineCap]) {
    computedLevel = config.noDeadlineCap;
    reasons.push(msg("priority.reason.cappedNoDeadline", { level: config.noDeadlineCap }));
  }

  const blockedBy = (task.dependsOn ?? [])
    .filter((id) => {
      const st = ctx.taskStatusById?.[id];
      return st !== "completed" && st !== "archived";
    })
    .sort();
  if (blockedBy.length > 0) reasons.push(msg("priority.reason.blockedBy", { count: blockedBy.length }));

  const isManual = !!task.manualPriority;
  const level = task.manualPriority ?? computedLevel;
  if (isManual) {
    reasons.unshift(msg("priority.reason.manualOverride", { level, computedLevel }));
  }

  return {
    taskId: task.id,
    score,
    level,
    computedLevel,
    factors,
    reasons,
    isOverdue,
    fitsInAvailableTime: fits,
    isManual,
    isBlocked: blockedBy.length > 0,
    blockedBy,
    remainingMinutes: remaining,
    availableMinutes: available,
    deadline,
  };
}

/** Sort comparator: level, then overdue, earliest deadline (none last), score, id. */
export function comparePriority(a: PriorityResult, b: PriorityResult): number {
  return (
    LEVEL_RANK[b.level] - LEVEL_RANK[a.level] ||
    Number(b.isOverdue) - Number(a.isOverdue) ||
    (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity) ||
    b.score - a.score ||
    (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0)
  );
}

export interface ComputePrioritiesOptions {
  /** Availability used to compute free study minutes before each deadline. */
  availability?: readonly DayAvailability[];
  goalSubjectIds?: readonly string[];
  /**
   * When true (default), work of tasks due earlier is subtracted from the time available to
   * later tasks — so two tasks due the same evening compete for the same free time.
   */
  accountForCompetingWork?: boolean;
  config?: Partial<PriorityConfig>;
}

/** Priorities for many tasks (active ones only), sorted by {@link comparePriority}. */
export function computePriorities(
  tasks: readonly EngineTask[],
  ctx: Pick<PriorityContext, "now" | "timezone">,
  options: ComputePrioritiesOptions = {},
): PriorityResult[] {
  const config = resolvePriorityConfig(options.config);
  const statusById: Record<string, TaskStatus> = {};
  for (const t of tasks) statusById[t.id] = t.status;
  const active = tasks.filter(isActiveTask);
  const withDeadline = active
    .map((t) => ({ t, deadline: taskDeadline(t, ctx.timezone, config.defaultDueTime) }))
    .sort(
      (a, b) =>
        (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity) || (a.t.id < b.t.id ? -1 : 1),
    );
  const accountCompeting = options.accountForCompetingWork ?? true;
  // Work due strictly earlier competes for the same free time; tasks sharing a deadline compete
  // with each other symmetrically (each sees the others' work), so if together they cannot
  // fit, every one of them is flagged.
  const remainingById = new Map(withDeadline.map(({ t }) => [t.id, remainingWorkMinutes(t)] as const));
  const groupTotals = new Map<number, number>();
  for (const { t, deadline } of withDeadline) {
    if (deadline) groupTotals.set(deadline.getTime(), (groupTotals.get(deadline.getTime()) ?? 0) + remainingById.get(t.id)!);
  }
  const results: PriorityResult[] = [];
  let earlierSum = 0;
  let currentGroup: number | null = null;
  let groupAccumulated = 0;
  for (const { t, deadline } of withDeadline) {
    const remaining = remainingById.get(t.id)!;
    let competing = 0;
    let availableMinutes: number | null = null;
    if (deadline) {
      const key = deadline.getTime();
      if (key !== currentGroup) {
        earlierSum += groupAccumulated;
        groupAccumulated = 0;
        currentGroup = key;
      }
      groupAccumulated += remaining;
      competing = accountCompeting ? earlierSum + (groupTotals.get(key)! - remaining) : 0;
      if (options.availability) availableMinutes = studyCapacityBetween(options.availability, ctx.now, deadline);
    }
    const r = computePriority(
      t,
      {
        ...ctx,
        availableMinutes,
        competingMinutes: competing,
        goalSubjectIds: options.goalSubjectIds,
        taskStatusById: statusById,
        remainingMinutes: remaining,
      },
      config,
    );
    if (r) results.push(r);
  }
  return results.sort(comparePriority);
}

export interface PriorityExplanation {
  taskId: string;
  level: PriorityLevel;
  headline: Message;
  reasons: Message[];
  /** Factors sorted by contribution (largest first). */
  factors: Array<{ name: PriorityFactorName; label: Message; percent: number; contribution: number }>;
  score: number;
}

/** Human-readable structure for the "Why is this a priority?" UI. */
export function explainPriority(result: PriorityResult): PriorityExplanation {
  const headline = result.isManual
    ? msg("priority.headline.manual", { level: result.level })
    : msg(`priority.headline.${result.level}`);
  return {
    taskId: result.taskId,
    level: result.level,
    headline,
    reasons: result.reasons,
    factors: [...result.factors]
      .sort((a, b) => b.contribution - a.contribution || FACTOR_ORDER.indexOf(a.name) - FACTOR_ORDER.indexOf(b.name))
      .map((f) => ({
        name: f.name,
        label: msg(`priority.factor.${f.name}`),
        percent: Math.round(f.value * 100),
        contribution: f.contribution,
      })),
    score: result.score,
  };
}

/**
 * The next instant after `ctx.now` at which this task's priority LEVEL changes purely because
 * time passes (other inputs held constant). Use it to schedule the next recalculation.
 * Returns `null` for tasks without a deadline, manual overrides, critical tasks, or inactive
 * tasks.
 */
export function nextPriorityChangeAt(
  task: EngineTask,
  ctx: PriorityContext,
  partialConfig?: Partial<PriorityConfig>,
): Date | null {
  const config = resolvePriorityConfig(partialConfig);
  const current = computePriority(task, ctx, config);
  if (!current || current.isManual || !current.deadline) return null;
  if (current.level === "critical") return null;
  const wSum = FACTOR_ORDER.reduce((s, n) => s + Math.max(0, config.weights[n]), 0) || 1;
  const wU = Math.max(0, config.weights.deadlineUrgency) / wSum;
  const urgencyContribution = current.factors.find((f) => f.name === "deadlineUrgency")!;
  const base = current.score - urgencyContribution.contribution;
  const deadlineMs = current.deadline.getTime();
  const candidates: number[] = [deadlineMs + 1];
  for (const level of ["medium", "high", "critical"] as const) {
    const T = config.thresholds[level];
    if (T <= current.score || wU <= 0) continue;
    const u = (T - base) / (wU * 100);
    if (u <= 0 || u > 1) continue;
    const daysBefore = -config.urgencyHalfLifeDays * Math.log2(u);
    const t = Math.ceil(deadlineMs - daysBefore * 86_400_000);
    if (t > ctx.now.getTime()) candidates.push(t);
  }
  candidates.sort((a, b) => a - b);
  for (const c of candidates) {
    // probe slightly after the analytic crossing to absorb rounding
    for (const probe of [c, c + 60_000, c + 3_600_000]) {
      if (probe > deadlineMs + 1 && c !== deadlineMs + 1) break;
      const r = computePriority(task, { ...ctx, now: new Date(probe) }, config);
      if (r && r.level !== current.level) {
        // refine: level is monotone in time → binary search the earliest changed minute
        let lo = ctx.now.getTime();
        let hi = probe;
        while (hi - lo > 60_000) {
          const mid = Math.floor((lo + hi) / 2);
          const m = computePriority(task, { ...ctx, now: new Date(mid) }, config);
          if (m && m.level !== current.level) hi = mid;
          else lo = mid;
        }
        return new Date(hi);
      }
    }
  }
  return null;
}

export interface RecalcOptions {
  /** Score change that alone triggers a recalculation (default 5 points). */
  minScoreDelta?: number;
}

/** Whether a change between two priority results is significant enough to persist/notify. */
export function shouldRecalculate(
  prev: PriorityResult | null,
  next: PriorityResult | null,
  options: RecalcOptions = {},
): boolean {
  if (!prev || !next) return prev !== next;
  return (
    prev.level !== next.level ||
    prev.isOverdue !== next.isOverdue ||
    prev.fitsInAvailableTime !== next.fitsInAvailableTime ||
    prev.isBlocked !== next.isBlocked ||
    Math.abs(prev.score - next.score) >= (options.minScoreDelta ?? 5)
  );
}
