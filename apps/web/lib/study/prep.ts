/**
 * Exam-preparation targets: upcoming assessments plus test-type tasks that have no assessment
 * row yet, with the evidence used by the readiness estimate. Pure (tested).
 */
import type { AssessmentRow, QuizAttemptRow, QuizRow, StudySessionRow, TaskRow } from "@syllo/database";
import { sessionMinutes } from "./analytics";
import { assessmentKind, estimateReadiness, revisionTarget, type Readiness } from "./readiness";

export const PREP_TYPES = new Set(["test", "exam", "summative_assessment", "formative_assessment"]);

export interface PrepTarget {
  key: string;
  assessmentId: string | null;
  task: TaskRow | null;
  title: string;
  subjectId: string | null;
  date: string | null;
  type: string;
  topics: string[];
}

export function buildTargets(assessments: readonly AssessmentRow[], tasks: readonly TaskRow[], today: string): PrepTarget[] {
  const taskByAssessment = new Map<string, TaskRow>();
  for (const t of tasks) if (t.assessment_id && !t.deleted_at) taskByAssessment.set(t.assessment_id, t);
  const out: PrepTarget[] = [];
  const seen = new Set<string>();
  for (const a of assessments) {
    if (!a.scheduled_on || a.scheduled_on < today) continue;
    const task = taskByAssessment.get(a.id) ?? null;
    if (task && (task.status === "completed" || task.status === "archived")) continue;
    seen.add(a.id);
    out.push({ key: `a:${a.id}`, assessmentId: a.id, task, title: a.title, subjectId: a.subject_id ?? task?.subject_id ?? null, date: a.scheduled_on, type: a.assessment_type, topics: a.topics });
  }
  for (const t of tasks) {
    if (t.deleted_at || !PREP_TYPES.has(t.task_type) || !t.due_date || t.due_date < today) continue;
    if (t.status !== "todo" && t.status !== "in_progress") continue;
    if (t.assessment_id && seen.has(t.assessment_id)) continue;
    out.push({ key: `t:${t.id}`, assessmentId: t.assessment_id, task: t, title: t.title, subjectId: t.subject_id, date: t.due_date, type: t.task_type, topics: [] });
  }
  return out.sort((a, b) => (a.date ?? "9999") < (b.date ?? "9999") ? -1 : (a.date ?? "9999") > (b.date ?? "9999") ? 1 : a.title.localeCompare(b.title));
}

export interface PlanSessionLike {
  date: string;
  durationMinutes: number;
}

export interface TargetEvidence {
  completedSessions: StudySessionRow[];
  plannedSessions: StudySessionRow[];
  attemptPercents: number[];
  planMinutes: number | null;
  readiness: Readiness;
}

export function attemptPercent(a: Pick<QuizAttemptRow, "completed_at" | "score" | "max_score">): number | null {
  if (!a.completed_at || a.score === null || !a.max_score) return null;
  return Math.round((Number(a.score) / Number(a.max_score)) * 1000) / 10;
}

export function targetEvidence(
  target: PrepTarget,
  input: { sessions: readonly StudySessionRow[]; quizzes: readonly QuizRow[]; attempts: readonly QuizAttemptRow[]; planSessions?: readonly PlanSessionLike[] | null },
): TargetEvidence {
  const linked = input.sessions.filter((s) => !s.deleted_at && ((target.assessmentId && s.assessment_id === target.assessmentId) || (target.task && s.task_id === target.task.id)));
  const completedSessions = linked.filter((s) => s.status === "completed" || (s.actual_minutes ?? 0) > 0);
  const plannedSessions = linked.filter((s) => s.status === "planned" || s.status === "in_progress");
  const quizIds = new Set(
    input.quizzes.filter((q) => (target.assessmentId && q.assessment_id === target.assessmentId) || (target.task && q.task_id === target.task.id)).map((q) => q.id),
  );
  const attemptPercents = input.attempts
    .filter((a) => quizIds.has(a.quiz_id))
    .map(attemptPercent)
    .filter((p): p is number => p !== null);
  const planMinutes = input.planSessions?.length ? input.planSessions.reduce((s, p) => s + p.durationMinutes, 0) : null;
  const readiness = estimateReadiness({
    completedSessions: completedSessions.map((s) => ({ minutes: sessionMinutes(s) })),
    attemptPercents,
    target: revisionTarget({ planMinutes, taskEstimateMinutes: target.task?.estimated_minutes ?? null, kind: assessmentKind(target.type) }),
  });
  return { completedSessions, plannedSessions, attemptPercents, planMinutes, readiness };
}

/** Plan structure for display: topic breakdown, milestones (practice tests) and final revision. */
export function planStructure<T extends { date: string; durationMinutes: number; topics: string[]; method: string; focus: string }>(sessions: readonly T[]) {
  const topics = new Map<string, { minutes: number; sessions: number }>();
  for (const s of sessions) {
    for (const t of s.topics.length ? s.topics : [s.focus]) {
      const cur = topics.get(t) ?? { minutes: 0, sessions: 0 };
      cur.minutes += Math.round(s.durationMinutes / Math.max(1, s.topics.length));
      cur.sessions++;
      topics.set(t, cur);
    }
  }
  const sorted = [...sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    topics: [...topics.entries()].map(([topic, v]) => ({ topic, ...v })).sort((a, b) => b.minutes - a.minutes),
    milestones: sorted.filter((s) => s.method === "practice_test" || s.method === "past_papers"),
    finalRevision: sorted.at(-1) ?? null,
    totalMinutes: sorted.reduce((s, x) => s + x.durationMinutes, 0),
  };
}
