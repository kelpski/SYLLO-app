import { describe, expect, it } from "vitest";
import {
  aiQuestionToRow,
  knowledgeGaps,
  parseNumberAnswer,
  recommendRevision,
  rowToQuestion,
  scoreAnswer,
  scoreAttempt,
  seededShuffle,
  type PracticeQuestion,
} from "./quiz";

const base = { topic: "Fractions", difficulty: "easy" as const, explanation: "Because." };

function roundTrip(q: Parameters<typeof aiQuestionToRow>[0], id = "q1"): PracticeQuestion {
  const row = aiQuestionToRow(q, 0);
  return rowToQuestion({ id, position: row.position, question_type: row.question_type, prompt: row.prompt, options: row.options, correct_answer: row.correct_answer, explanation: row.explanation, points: row.points });
}

describe("AI question ↔ row mapping", () => {
  it("maps single vs multiple choice and keeps topic metadata", () => {
    const single = roundTrip({ type: "multiple_choice", prompt: "1/2 + 1/4?", options: ["3/4", "2/6", "1"], correctOptionIndexes: [0], ...base });
    expect(single.type).toBe("single_choice");
    expect(single.meta).toEqual({ topic: "Fractions", difficulty: "easy", origin: "ai" });
    const multi = roundTrip({ type: "multiple_choice", prompt: "Primes?", options: ["2", "4", "5"], correctOptionIndexes: [2, 0], ...base });
    expect(multi.type).toBe("multiple_choice");
    expect(multi.correct).toEqual({ kind: "choice", indexes: [0, 2] });
  });

  it("shuffles matching options deterministically", () => {
    const q = roundTrip({ type: "matching", prompt: "Match", pairs: [{ left: "H", right: "Hydrogen" }, { left: "O", right: "Oxygen" }, { left: "C", right: "Carbon" }], ...base });
    expect([...q.options].sort()).toEqual(["Carbon", "Hydrogen", "Oxygen"]);
    expect(seededShuffle([1, 2, 3, 4], 5)).toEqual(seededShuffle([1, 2, 3, 4], 5));
  });
});

describe("scoring", () => {
  it("scores choice, true/false and short answers (case/diacritic tolerant)", () => {
    const mc = roundTrip({ type: "multiple_choice", prompt: "p", options: ["a", "b", "c"], correctOptionIndexes: [0, 2], ...base });
    expect(scoreAnswer(mc, { kind: "choice", indexes: [2, 0] }).isCorrect).toBe(true);
    expect(scoreAnswer(mc, { kind: "choice", indexes: [0] }).isCorrect).toBe(false);
    const tf = roundTrip({ type: "true_false", prompt: "p", answer: false, ...base });
    expect(scoreAnswer(tf, { kind: "boolean", value: false }).pointsAwarded).toBe(1);
    const sa = roundTrip({ type: "short_answer", prompt: "Capital of Latvia?", acceptedAnswers: ["Rīga"], ...base });
    expect(scoreAnswer(sa, { kind: "text", text: "  riga. " }).isCorrect).toBe(true);
    expect(scoreAnswer(sa, { kind: "text", text: "Liepāja" }).isCorrect).toBe(false);
  });

  it("scores calculations with tolerance and comma decimals", () => {
    const calc = roundTrip({ type: "calculation", prompt: "p", answer: 3.5, tolerance: 0.1, unit: "m", workedSolution: "…", ...base });
    expect(scoreAnswer(calc, { kind: "number", text: "3,45 m" }).isCorrect).toBe(true);
    expect(scoreAnswer(calc, { kind: "number", text: "3.7" }).isCorrect).toBe(false);
    expect(parseNumberAnswer("1 200,5")).toBe(1200.5);
    expect(parseNumberAnswer("−2")).toBe(-2);
    expect(parseNumberAnswer("abc")).toBeNull();
    const noTol = roundTrip({ type: "calculation", prompt: "p", answer: 200, tolerance: null, unit: null, workedSolution: "", ...base });
    expect(scoreAnswer(noTol, { kind: "number", text: "200.9" }).isCorrect).toBe(true); // 0.5 %
    expect(scoreAnswer(noTol, { kind: "number", text: "202" }).isCorrect).toBe(false);
  });

  it("gives partial credit for matching and leaves open answers pending", () => {
    const m = roundTrip({ type: "matching", prompt: "p", pairs: [{ left: "a", right: "1" }, { left: "b", right: "2" }], ...base });
    const s = scoreAnswer(m, { kind: "matching", pairs: { a: "1", b: "1" } });
    expect(s).toMatchObject({ isCorrect: false, pointsAwarded: 0.5 });
    const open = roundTrip({ type: "open_ended", prompt: "Explain", rubric: ["x"], sampleAnswer: "y", ...base });
    expect(scoreAnswer(open, { kind: "open", text: "My answer" })).toMatchObject({ isCorrect: null, pointsAwarded: null, answered: true });
    expect(scoreAnswer(open, undefined)).toMatchObject({ answered: false, pointsAwarded: 0 });
  });

  it("totals an attempt over evaluated questions only", () => {
    const res = scoreAttempt([
      { questionId: "1", isCorrect: true, pointsAwarded: 1, maxPoints: 1, answered: true },
      { questionId: "2", isCorrect: false, pointsAwarded: 0.5, maxPoints: 1, answered: true },
      { questionId: "3", isCorrect: null, pointsAwarded: null, maxPoints: 1, answered: true },
    ]);
    expect(res).toEqual({ score: 1.5, maxScore: 3, percent: 75, correctCount: 1, pendingCount: 1, answeredCount: 3 });
    expect(scoreAttempt([]).percent).toBeNull();
  });
});

describe("knowledge gaps and revision", () => {
  const q = (id: string, topic: string | null): PracticeQuestion => ({
    id,
    position: 0,
    type: "true_false",
    prompt: "p",
    options: [],
    correct: { kind: "boolean", value: true },
    explanation: null,
    points: 1,
    meta: { topic, difficulty: null, origin: "ai" },
  });
  const qs = [q("1", "Algebra"), q("2", "Algebra"), q("3", "Geometry"), q("4", null)];
  const scored = [
    { questionId: "1", isCorrect: false, pointsAwarded: 0, maxPoints: 1, answered: true },
    { questionId: "2", isCorrect: true, pointsAwarded: 1, maxPoints: 1, answered: true },
    { questionId: "3", isCorrect: true, pointsAwarded: 1, maxPoints: 1, answered: true },
    { questionId: "4", isCorrect: false, pointsAwarded: 0, maxPoints: 1, answered: true },
  ];

  it("lists weak topics, weakest first", () => {
    const gaps = knowledgeGaps(qs, scored, { fallbackTopic: "General" });
    expect(gaps.map((g) => [g.topic, g.accuracy])).toEqual([
      ["General", 0],
      ["Algebra", 0.5],
    ]);
  });

  it("proposes sessions from tomorrow and stops before the assessment", () => {
    const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const gaps = knowledgeGaps(qs, scored, { fallbackTopic: "General" });
    expect(recommendRevision(gaps, "2026-03-01", add)).toEqual([
      { topic: "General", date: "2026-03-02", minutes: 30 },
      { topic: "Algebra", date: "2026-03-03", minutes: 20 },
    ]);
    expect(recommendRevision(gaps, "2026-03-01", add, { beforeDate: "2026-03-03" })).toHaveLength(1);
  });
});
