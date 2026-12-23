import type { AssessmentRow, QuizAttemptRow, QuizRow, StudySessionRow, TaskRow } from "@syllo/database";
import { describe, expect, it } from "vitest";
import { attemptPercent, buildTargets, planStructure, targetEvidence } from "./prep";

const TODAY = "2026-03-04";
const task = (over: Partial<TaskRow>): TaskRow =>
  ({ id: "t", title: "Task", subject_id: "s1", task_type: "test", status: "todo", due_date: "2026-03-10", assessment_id: null, estimated_minutes: null, deleted_at: null, ...over }) as TaskRow;
const assessment = (over: Partial<AssessmentRow>): AssessmentRow =>
  ({ id: "a", title: "Test", subject_id: "s1", assessment_type: "test", scheduled_on: "2026-03-08", topics: [], ...over }) as AssessmentRow;
const session = (over: Partial<StudySessionRow>): StudySessionRow =>
  ({ id: "s", task_id: null, assessment_id: null, status: "completed", planned_minutes: 30, actual_minutes: 30, deleted_at: null, ...over }) as StudySessionRow;

describe("buildTargets", () => {
  it("merges assessments with their tasks, adds task-only tests and skips past or finished ones", () => {
    const targets = buildTargets(
      [assessment({ id: "a1", title: "Bio test" }), assessment({ id: "old", scheduled_on: "2026-03-01" }), assessment({ id: "done" })],
      [
        task({ id: "t1", assessment_id: "a1", estimated_minutes: 90 }),
        task({ id: "t2", title: "Maths exam", task_type: "exam", due_date: "2026-03-05" }),
        task({ id: "t3", assessment_id: "done", status: "completed" }),
        task({ id: "t4", task_type: "homework" }),
        task({ id: "t5", due_date: "2026-03-01" }),
      ],
      TODAY,
    );
    expect(targets.map((t) => [t.key, t.task?.id ?? null])).toEqual([
      ["t:t2", "t2"],
      ["a:a1", "t1"],
    ]);
  });
});

describe("targetEvidence", () => {
  it("counts sessions and practice tests linked by assessment or directly by task", () => {
    const [target] = buildTargets([], [task({ id: "t1", estimated_minutes: 100 })], TODAY);
    const quizzes = [{ id: "q1", assessment_id: null, task_id: "t1" }, { id: "q2", assessment_id: null, task_id: "other" }] as QuizRow[];
    const attempts = [
      { quiz_id: "q1", completed_at: "x", score: 8, max_score: 10 },
      { quiz_id: "q1", completed_at: null, score: null, max_score: null },
      { quiz_id: "q2", completed_at: "x", score: 1, max_score: 10 },
    ] as QuizAttemptRow[];
    const ev = targetEvidence(target!, {
      sessions: [session({ task_id: "t1", actual_minutes: 50 }), session({ task_id: "t1", status: "planned", actual_minutes: null }), session({ task_id: "x" })],
      quizzes,
      attempts,
    });
    expect(ev.completedSessions).toHaveLength(1);
    expect(ev.plannedSessions).toHaveLength(1);
    expect(ev.attemptPercents).toEqual([80]);
    // 0.5 × 40 + 0.8 × 60 = 68
    expect(ev.readiness).toMatchObject({ status: "estimate", score: 68, target: { minutes: 100, source: "task_estimate" } });
  });

  it("uses the plan total as the target and reports attempt percentages", () => {
    const [target] = buildTargets([assessment({ id: "a1" })], [], TODAY);
    const ev = targetEvidence(target!, { sessions: [], quizzes: [], attempts: [], planSessions: [{ date: "2026-03-05", durationMinutes: 40 }, { date: "2026-03-06", durationMinutes: 50 }] });
    expect(ev.readiness).toMatchObject({ status: "no_evidence", target: { minutes: 90, source: "plan" } });
    expect(attemptPercent({ completed_at: "x", score: 7, max_score: 9 })).toBe(77.8);
    expect(attemptPercent({ completed_at: null, score: 7, max_score: 9 })).toBeNull();
  });
});

describe("planStructure", () => {
  it("breaks a plan into topics, milestones and the final review", () => {
    const s = (date: string, method: string, topics: string[], durationMinutes = 30) => ({ date, method, topics, durationMinutes, focus: topics[0] ?? "Review" });
    const plan = planStructure([s("2026-03-06", "practice_test", ["Cells"]), s("2026-03-05", "active_recall", ["Cells", "DNA"], 40), s("2026-03-07", "spaced_review", [])]);
    expect(plan.topics).toEqual([
      { topic: "Cells", minutes: 50, sessions: 2 },
      { topic: "Review", minutes: 30, sessions: 1 },
      { topic: "DNA", minutes: 20, sessions: 1 },
    ]);
    expect(plan.milestones.map((m) => m.date)).toEqual(["2026-03-06"]);
    expect(plan.finalRevision?.date).toBe("2026-03-07");
    expect(plan.totalMinutes).toBe(100);
  });
});
