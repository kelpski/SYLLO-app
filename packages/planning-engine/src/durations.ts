/**
 * Duration estimates.
 *
 * 1. **Defaults** by task type × difficulty: `DEFAULT_TYPE_MINUTES[type] × DIFFICULTY_MULTIPLIER[d]`,
 *    rounded to 5 minutes.
 * 2. **Personalised**: the student's history of (estimated, actual) minutes. We compute the
 *    geometric mean of `actual / estimated` ratios (robust to outliers; each ratio clamped to
 *    [0.25, 4]) and shrink it toward 1.0 in log space:
 *
 *        logRatio = (n · mean(log rᵢ)) / (n + priorStrength)
 *
 *    so with few samples the estimate stays close to the base. The most specific sample pool
 *    with at least `minSamples` samples is used: subject+type → subject → type. Below that the
 *    default is returned with `basis: 'default'`. The final ratio is clamped to [0.5, 2.5].
 */
import type { TaskType } from "@syllo/types";
import type { EngineTask } from "./types";

export const DEFAULT_TYPE_MINUTES: Record<TaskType, number> = {
  homework: 30,
  test: 120,
  formative_assessment: 45,
  summative_assessment: 150,
  exam: 240,
  presentation: 120,
  research_project: 240,
  reading: 30,
  revision: 45,
  assignment: 60,
  group_project: 120,
  practical_work: 60,
  personal: 30,
  custom: 30,
};

/** Multiplier by difficulty 1..5 (3 = typical). */
export const DIFFICULTY_MULTIPLIER: Record<number, number> = { 1: 0.6, 2: 0.8, 3: 1, 4: 1.3, 5: 1.6 };

const round5 = (n: number): number => Math.max(5, Math.round(n / 5) * 5);

export function clampDifficulty(d: number | null | undefined): number {
  if (d === null || d === undefined || !Number.isFinite(d)) return 3;
  return Math.min(5, Math.max(1, Math.round(d)));
}

export function defaultEstimateMinutes(type: TaskType, difficulty?: number | null): number {
  return round5(DEFAULT_TYPE_MINUTES[type] * DIFFICULTY_MULTIPLIER[clampDifficulty(difficulty)]!);
}

export interface DurationSample {
  subjectId: string | null;
  type: TaskType;
  estimatedMinutes: number;
  actualMinutes: number;
  completedAt?: Date;
}

export interface DurationEstimateOptions {
  minSamples?: number;
  priorStrength?: number;
  /** Only use samples completed at or after this instant (e.g. last 12 weeks). */
  since?: Date;
}

export interface DurationEstimate {
  minutes: number;
  basis: "default" | "personalised";
  sampleSize: number;
  /** Multiplicative correction applied to the base estimate (1 = none). */
  ratio: number;
  /** Which sample pool was used. */
  pool: "subject_type" | "subject" | "type" | null;
}

export interface DurationEstimateInput {
  type: TaskType;
  difficulty?: number | null;
  subjectId?: string | null;
  /** The student's own estimate; when absent the default for type × difficulty is used. */
  baseMinutes?: number | null;
}

/** Geometric-mean ratio with log-space shrinkage toward 1. */
export function shrunkRatio(samples: readonly DurationSample[], priorStrength: number): number {
  if (samples.length === 0) return 1;
  let sum = 0;
  for (const s of samples) {
    const r = Math.min(4, Math.max(0.25, s.actualMinutes / s.estimatedMinutes));
    sum += Math.log(r);
  }
  const n = samples.length;
  const logRatio = sum / (n + priorStrength);
  return Math.min(2.5, Math.max(0.5, Math.exp(logRatio)));
}

export function estimateDuration(
  input: DurationEstimateInput,
  history: readonly DurationSample[] = [],
  options: DurationEstimateOptions = {},
): DurationEstimate {
  const minSamples = options.minSamples ?? 3;
  const priorStrength = options.priorStrength ?? 3;
  const base =
    input.baseMinutes && input.baseMinutes > 0 ? input.baseMinutes : defaultEstimateMinutes(input.type, input.difficulty);
  const valid = history.filter(
    (s) =>
      s.estimatedMinutes > 0 &&
      s.actualMinutes > 0 &&
      (!options.since || !s.completedAt || s.completedAt.getTime() >= options.since.getTime()),
  );
  const subjectId = input.subjectId ?? null;
  const pools: Array<[DurationEstimate["pool"], DurationSample[]]> = [
    ["subject_type", subjectId ? valid.filter((s) => s.subjectId === subjectId && s.type === input.type) : []],
    ["subject", subjectId ? valid.filter((s) => s.subjectId === subjectId) : []],
    ["type", valid.filter((s) => s.type === input.type)],
  ];
  for (const [pool, samples] of pools) {
    if (samples.length >= minSamples) {
      const ratio = shrunkRatio(samples, priorStrength);
      return {
        minutes: round5(base * ratio),
        basis: "personalised",
        sampleSize: samples.length,
        ratio: Math.round(ratio * 1000) / 1000,
        pool,
      };
    }
  }
  return { minutes: round5(base), basis: "default", sampleSize: 0, ratio: 1, pool: null };
}

export interface RemainingWorkOptions {
  /** Floor for active tasks whose progress says "done" but which are not marked complete. */
  minRemainingMinutes?: number;
}

/** Total estimated minutes of a task (explicit estimate or the default for its type). */
export function taskEstimateMinutes(task: EngineTask): number {
  return task.estimatedMinutes && task.estimatedMinutes > 0
    ? task.estimatedMinutes
    : defaultEstimateMinutes(task.type, task.difficulty);
}

/** Fraction 0..1 of the task already done (progress %, subtasks, or actual vs estimate). */
export function progressFraction(task: EngineTask): number {
  if (task.status === "completed" || task.status === "archived") return 1;
  if (task.progressPercent !== null && task.progressPercent !== undefined) {
    return Math.min(1, Math.max(0, task.progressPercent / 100));
  }
  const subtasks = task.subtasks ?? [];
  if (subtasks.length > 0) {
    if (subtasks.every((s) => s.estimatedMinutes && s.estimatedMinutes > 0)) {
      const total = subtasks.reduce((a, s) => a + s.estimatedMinutes!, 0);
      const done = subtasks.filter((s) => s.completed).reduce((a, s) => a + s.estimatedMinutes!, 0);
      return total > 0 ? done / total : 0;
    }
    return subtasks.filter((s) => s.completed).length / subtasks.length;
  }
  const est = taskEstimateMinutes(task);
  return Math.min(1, Math.max(0, (task.actualMinutes ?? 0) / est));
}

/**
 * Remaining work in minutes (step 2 of the scheduler): `estimate × (1 − progress)`, with a
 * small floor for active tasks that ran over their estimate but are not yet marked complete.
 */
export function remainingWorkMinutes(task: EngineTask, options: RemainingWorkOptions = {}): number {
  if (task.status === "completed" || task.status === "archived") return 0;
  const floor = options.minRemainingMinutes ?? 10;
  const est = taskEstimateMinutes(task);
  const remaining = Math.round(est * (1 - progressFraction(task)));
  return Math.max(floor, remaining);
}
