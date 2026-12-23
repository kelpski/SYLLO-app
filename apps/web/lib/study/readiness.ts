/**
 * Exam readiness estimate. Based ONLY on recorded evidence — completed revision sessions and
 * practice-test scores — never on guesses. It is guidance, not a prediction of the result:
 * the UI always shows it with a "not a guarantee" note and the evidence it used.
 *
 * - preparation = completed revision minutes / target revision minutes (capped at 1)
 * - practice    = average percentage of evaluated practice-test attempts (0..1)
 * - score       = practice available: 40 % preparation + 60 % practice
 *                 no practice yet:    preparation only, capped at 60 (knowledge is unverified)
 * - with no completed session and no attempt there is no estimate ("no_evidence").
 */

export type AssessmentKind = "test" | "exam" | "summative_assessment" | "formative_assessment" | "other";

/** Default revision targets (minutes) when there is no plan or estimate. Shown as defaults. */
export const DEFAULT_REVISION_MINUTES: Record<AssessmentKind, number> = {
  formative_assessment: 60,
  test: 120,
  summative_assessment: 150,
  exam: 300,
  other: 90,
};

export function assessmentKind(type: string | null | undefined): AssessmentKind {
  return type === "test" || type === "exam" || type === "summative_assessment" || type === "formative_assessment" ? type : "other";
}

export type TargetSource = "plan" | "task_estimate" | "default";

export interface RevisionTarget {
  minutes: number;
  source: TargetSource;
}

/** Plan sessions total > linked task estimate > default for the assessment type. */
export function revisionTarget(input: { planMinutes?: number | null; taskEstimateMinutes?: number | null; kind: AssessmentKind }): RevisionTarget {
  if (input.planMinutes && input.planMinutes > 0) return { minutes: Math.round(input.planMinutes), source: "plan" };
  if (input.taskEstimateMinutes && input.taskEstimateMinutes > 0) return { minutes: Math.round(input.taskEstimateMinutes), source: "task_estimate" };
  return { minutes: DEFAULT_REVISION_MINUTES[input.kind], source: "default" };
}

export interface ReadinessInput {
  completedSessions: readonly { minutes: number }[];
  /** Percentages 0..100 of evaluated practice-test attempts for this assessment/subject. */
  attemptPercents: readonly number[];
  target: RevisionTarget;
}

export type ReadinessBand = "early" | "building" | "on_track" | "well_prepared";

export type Readiness =
  | { status: "no_evidence"; target: RevisionTarget; completedMinutes: 0; remainingMinutes: number }
  | {
      status: "estimate";
      /** 0..100 */
      score: number;
      band: ReadinessBand;
      target: RevisionTarget;
      completedMinutes: number;
      remainingMinutes: number;
      preparation: number;
      practice: number | null;
      sessionCount: number;
      attemptCount: number;
      /** False when no practice test exists yet: the estimate only reflects time spent. */
      knowledgeVerified: boolean;
    };

export function bandOf(score: number): ReadinessBand {
  if (score >= 80) return "well_prepared";
  if (score >= 60) return "on_track";
  if (score >= 30) return "building";
  return "early";
}

export function estimateReadiness(input: ReadinessInput): Readiness {
  const completedMinutes = Math.round(input.completedSessions.reduce((s, x) => s + Math.max(0, x.minutes), 0));
  const attempts = input.attemptPercents.filter((p) => Number.isFinite(p)).map((p) => Math.min(100, Math.max(0, p)));
  const target = input.target;
  const remainingMinutes = Math.max(0, target.minutes - completedMinutes);
  if (completedMinutes === 0 && attempts.length === 0) {
    return { status: "no_evidence", target, completedMinutes: 0, remainingMinutes };
  }
  const preparation = target.minutes > 0 ? Math.min(1, completedMinutes / target.minutes) : 0;
  const practice = attempts.length ? attempts.reduce((s, p) => s + p, 0) / attempts.length / 100 : null;
  const raw = practice === null ? Math.min(60, preparation * 60) : preparation * 40 + practice * 60;
  const score = Math.round(raw);
  return {
    status: "estimate",
    score,
    band: bandOf(score),
    target,
    completedMinutes,
    remainingMinutes,
    preparation: Math.round(preparation * 100) / 100,
    practice: practice === null ? null : Math.round(practice * 100) / 100,
    sessionCount: input.completedSessions.filter((s) => s.minutes > 0).length,
    attemptCount: attempts.length,
    knowledgeVerified: practice !== null,
  };
}

/** Whole days from today to the assessment date (negative when it has passed). */
export function daysUntil(date: string, today: string): number {
  const a = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round((a - b) / 86_400_000);
}
