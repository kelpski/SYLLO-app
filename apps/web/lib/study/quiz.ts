/**
 * Practice tests: mapping between AI questions and `quiz_questions` rows, answer scoring,
 * knowledge-gap detection and recommended revision. Pure functions (tested).
 *
 * Storage (`quiz_questions`):
 * - `question_type`: single_choice | multiple_choice | true_false | short_answer | calculation | matching | open
 * - `options`: answer options (choice), shuffled right-hand items (matching), otherwise []
 * - `correct_answer`: { kind-specific answer…, meta: { topic, difficulty, origin } }
 */
import type { QuizQuestion as AiQuizQuestion } from "@syllo/ai";
import type { Enums, Json } from "@syllo/database";

export type DbQuestionType = Enums<"quiz_question_type">;
export type Difficulty = "easy" | "medium" | "hard";

export const QUESTION_TYPES = ["multiple_choice", "short_answer", "true_false", "calculation", "matching", "open_ended"] as const;
export type QuestionTypeOption = (typeof QUESTION_TYPES)[number];

export interface QuestionMeta {
  topic: string | null;
  difficulty: Difficulty | null;
  origin: "ai" | "manual";
}

export type CorrectAnswer =
  | { kind: "choice"; indexes: number[] }
  | { kind: "boolean"; value: boolean }
  | { kind: "text"; accepted: string[] }
  | { kind: "number"; value: number; tolerance: number | null; unit: string | null; workedSolution: string | null }
  | { kind: "matching"; pairs: { left: string; right: string }[] }
  | { kind: "open"; rubric: string[]; sampleAnswer: string | null };

/** A question as the UI uses it (parsed from a row). */
export interface PracticeQuestion {
  id: string;
  position: number;
  type: DbQuestionType;
  prompt: string;
  options: string[];
  correct: CorrectAnswer;
  explanation: string | null;
  points: number;
  meta: QuestionMeta;
}

export type AnswerValue =
  | { kind: "choice"; indexes: number[] }
  | { kind: "boolean"; value: boolean }
  | { kind: "text"; text: string }
  | { kind: "number"; text: string }
  | { kind: "matching"; pairs: Record<string, string> }
  | { kind: "open"; text: string };

export interface ScoredAnswer {
  questionId: string;
  /** null = needs evaluation (open-ended not yet evaluated). */
  isCorrect: boolean | null;
  pointsAwarded: number | null;
  maxPoints: number;
  answered: boolean;
}

// ── AI → rows ───────────────────────────────────────────────────────────────

/** Deterministic Fisher–Yates shuffle with a seed (matching options must not reveal the order). */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface QuestionInsertShape {
  position: number;
  question_type: DbQuestionType;
  prompt: string;
  options: Json;
  correct_answer: Json;
  explanation: string | null;
  points: number;
}

export function aiQuestionToRow(q: AiQuizQuestion, position: number, origin: "ai" | "manual" = "ai"): QuestionInsertShape {
  const meta: QuestionMeta = { topic: q.topic?.trim() || null, difficulty: q.difficulty, origin };
  const base = { position, prompt: q.prompt.slice(0, 4000), explanation: q.explanation || null, points: 1 };
  let type: DbQuestionType;
  let options: unknown[] = [];
  let correct: CorrectAnswer;
  switch (q.type) {
    case "multiple_choice":
      type = q.correctOptionIndexes.length > 1 ? "multiple_choice" : "single_choice";
      options = q.options;
      correct = { kind: "choice", indexes: [...new Set(q.correctOptionIndexes)].sort((a, b) => a - b) };
      break;
    case "true_false":
      type = "true_false";
      correct = { kind: "boolean", value: q.answer };
      break;
    case "short_answer":
      type = "short_answer";
      correct = { kind: "text", accepted: q.acceptedAnswers };
      break;
    case "calculation":
      type = "calculation";
      correct = { kind: "number", value: q.answer, tolerance: q.tolerance, unit: q.unit, workedSolution: q.workedSolution || null };
      break;
    case "matching":
      type = "matching";
      options = seededShuffle(
        q.pairs.map((p) => p.right),
        position * 7919 + q.pairs.length,
      );
      correct = { kind: "matching", pairs: q.pairs };
      break;
    case "open_ended":
      type = "open";
      correct = { kind: "open", rubric: q.rubric, sampleAnswer: q.sampleAnswer || null };
      break;
  }
  return { ...base, question_type: type, options: options as Json, correct_answer: { ...correct, meta } as unknown as Json };
}

// ── rows → UI ───────────────────────────────────────────────────────────────

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function parseCorrect(type: DbQuestionType, raw: unknown): CorrectAnswer {
  const r = asRecord(raw);
  switch (type) {
    case "single_choice":
    case "multiple_choice":
      return { kind: "choice", indexes: Array.isArray(r.indexes) ? r.indexes.filter((i): i is number => Number.isInteger(i)) : [] };
    case "true_false":
      return { kind: "boolean", value: r.value === true };
    case "short_answer":
      return { kind: "text", accepted: asStrings(r.accepted) };
    case "calculation":
      return {
        kind: "number",
        value: typeof r.value === "number" ? r.value : Number.NaN,
        tolerance: typeof r.tolerance === "number" ? r.tolerance : null,
        unit: typeof r.unit === "string" ? r.unit : null,
        workedSolution: typeof r.workedSolution === "string" ? r.workedSolution : null,
      };
    case "matching":
      return {
        kind: "matching",
        pairs: Array.isArray(r.pairs)
          ? r.pairs.map(asRecord).filter((p) => typeof p.left === "string" && typeof p.right === "string").map((p) => ({ left: p.left as string, right: p.right as string }))
          : [],
      };
    case "open":
    default:
      return { kind: "open", rubric: asStrings(r.rubric), sampleAnswer: typeof r.sampleAnswer === "string" ? r.sampleAnswer : null };
  }
}

export function parseMeta(raw: unknown): QuestionMeta {
  const m = asRecord(asRecord(raw).meta);
  const d = m.difficulty;
  return {
    topic: typeof m.topic === "string" && m.topic.trim() ? m.topic.trim() : null,
    difficulty: d === "easy" || d === "medium" || d === "hard" ? d : null,
    origin: m.origin === "manual" ? "manual" : "ai",
  };
}

export function rowToQuestion(row: {
  id: string;
  position: number;
  question_type: DbQuestionType;
  prompt: string;
  options: Json;
  correct_answer: Json | null;
  explanation: string | null;
  points: number;
}): PracticeQuestion {
  return {
    id: row.id,
    position: row.position,
    type: row.question_type,
    prompt: row.prompt,
    options: asStrings(row.options),
    correct: parseCorrect(row.question_type, row.correct_answer),
    explanation: row.explanation,
    points: Number(row.points) || 0,
    meta: parseMeta(row.correct_answer),
  };
}

// ── scoring ─────────────────────────────────────────────────────────────────

/** Lowercase, trimmed, single spaces, surrounding punctuation removed (Latvian letters kept). */
export function normaliseAnswer(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s"'«»„“”.,;:!?()]+|[\s"'«»„“”.,;:!?()]+$/g, "");
}

const stripDiacritics = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Accepts "3,5", "3.5", "1 200", "-2" and an optional trailing unit. */
export function parseNumberAnswer(text: string): number | null {
  const m = /^\s*([+-−]?\s*[\d\s]*[.,]?\d+(?:[eE][+-]?\d+)?)/.exec(text.replace(/\u2212/g, "-"));
  if (!m) return null;
  const n = Number(m[1]!.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Default tolerance when the question has none: 0.5 % of the answer, at least 1e-9. */
export function numberTolerance(value: number, tolerance: number | null): number {
  if (tolerance !== null && tolerance >= 0) return tolerance;
  return Math.max(1e-9, Math.abs(value) * 0.005);
}

export function isAnswered(answer: AnswerValue | undefined): boolean {
  if (!answer) return false;
  switch (answer.kind) {
    case "choice":
      return answer.indexes.length > 0;
    case "boolean":
      return true;
    case "text":
    case "number":
    case "open":
      return answer.text.trim().length > 0;
    case "matching":
      return Object.values(answer.pairs).some(Boolean);
  }
}

export function scoreAnswer(q: PracticeQuestion, answer: AnswerValue | undefined): ScoredAnswer {
  const max = q.points;
  const res = (isCorrect: boolean | null, points: number | null): ScoredAnswer => ({
    questionId: q.id,
    isCorrect,
    pointsAwarded: points === null ? null : Math.round(points * 100) / 100,
    maxPoints: max,
    answered: isAnswered(answer),
  });
  if (!isAnswered(answer)) return { ...res(false, 0), answered: false };
  const a = answer!;
  const c = q.correct;
  if (c.kind === "choice" && a.kind === "choice") {
    const want = new Set(c.indexes);
    const got = new Set(a.indexes);
    const ok = want.size === got.size && [...want].every((i) => got.has(i));
    return res(ok, ok ? max : 0);
  }
  if (c.kind === "boolean" && a.kind === "boolean") return res(a.value === c.value, a.value === c.value ? max : 0);
  if (c.kind === "text" && (a.kind === "text" || a.kind === "open")) {
    const given = normaliseAnswer(a.text);
    const ok = c.accepted.some((acc) => {
      const n = normaliseAnswer(acc);
      return n === given || stripDiacritics(n) === stripDiacritics(given);
    });
    return res(ok, ok ? max : 0);
  }
  if (c.kind === "number" && (a.kind === "number" || a.kind === "text")) {
    const n = parseNumberAnswer(a.text);
    const ok = n !== null && Number.isFinite(c.value) && Math.abs(n - c.value) <= numberTolerance(c.value, c.tolerance) + 1e-12;
    return res(ok, ok ? max : 0);
  }
  if (c.kind === "matching" && a.kind === "matching") {
    if (c.pairs.length === 0) return res(false, 0);
    const correct = c.pairs.filter((p) => a.pairs[p.left] === p.right).length;
    return res(correct === c.pairs.length, (correct / c.pairs.length) * max);
  }
  if (c.kind === "open") return res(null, null); // evaluated separately (self-check or AI, labelled)
  return res(false, 0);
}

export interface AttemptScore {
  score: number;
  maxScore: number;
  /** 0..100, over evaluated questions only; null when nothing is evaluated. */
  percent: number | null;
  correctCount: number;
  pendingCount: number;
  answeredCount: number;
}

export function scoreAttempt(scored: readonly ScoredAnswer[]): AttemptScore {
  let score = 0;
  let evaluatedMax = 0;
  let maxScore = 0;
  let correctCount = 0;
  let pendingCount = 0;
  let answeredCount = 0;
  for (const s of scored) {
    maxScore += s.maxPoints;
    if (s.answered) answeredCount++;
    if (s.pointsAwarded === null) {
      pendingCount++;
      continue;
    }
    evaluatedMax += s.maxPoints;
    score += s.pointsAwarded;
    if (s.isCorrect) correctCount++;
  }
  return {
    score: Math.round(score * 100) / 100,
    maxScore,
    percent: evaluatedMax > 0 ? Math.round((score / evaluatedMax) * 1000) / 10 : null,
    correctCount,
    pendingCount,
    answeredCount,
  };
}

export interface KnowledgeGap {
  topic: string;
  correct: number;
  total: number;
  /** 0..1 */
  accuracy: number;
}

/**
 * Topics where the student scored below `threshold` (default 0.7). Questions without a topic
 * are grouped under `fallbackTopic`. Pending (unevaluated) answers are ignored. Weakest first.
 */
export function knowledgeGaps(
  questions: readonly PracticeQuestion[],
  scored: readonly ScoredAnswer[],
  options: { threshold?: number; fallbackTopic: string },
): KnowledgeGap[] {
  const threshold = options.threshold ?? 0.7;
  const byId = new Map(scored.map((s) => [s.questionId, s]));
  const stats = new Map<string, { points: number; max: number; correct: number; total: number }>();
  for (const q of questions) {
    const s = byId.get(q.id);
    if (!s || s.pointsAwarded === null || s.maxPoints <= 0) continue;
    const topic = q.meta.topic ?? options.fallbackTopic;
    const st = stats.get(topic) ?? { points: 0, max: 0, correct: 0, total: 0 };
    st.points += s.pointsAwarded;
    st.max += s.maxPoints;
    st.total++;
    if (s.isCorrect) st.correct++;
    stats.set(topic, st);
  }
  return [...stats.entries()]
    .map(([topic, st]) => ({ topic, correct: st.correct, total: st.total, accuracy: st.max > 0 ? st.points / st.max : 0 }))
    .filter((g) => g.accuracy < threshold)
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total || a.topic.localeCompare(b.topic));
}

export interface RevisionProposal {
  topic: string;
  /** Local date (YYYY-MM-DD). */
  date: string;
  minutes: number;
}

/**
 * One short revision session per gap on consecutive days starting tomorrow (weakest first):
 * 30 minutes below 40 % accuracy, otherwise 20 minutes. Never on or after `beforeDate` (the
 * assessment date) when given. Only a proposal: sessions are created after confirmation.
 */
export function recommendRevision(
  gaps: readonly KnowledgeGap[],
  today: string,
  addDays: (date: string, days: number) => string,
  options: { beforeDate?: string | null; max?: number } = {},
): RevisionProposal[] {
  const out: RevisionProposal[] = [];
  for (const [i, g] of gaps.slice(0, options.max ?? 5).entries()) {
    const date = addDays(today, i + 1);
    if (options.beforeDate && date >= options.beforeDate) break;
    out.push({ topic: g.topic, date, minutes: g.accuracy < 0.4 ? 30 : 20 });
  }
  return out;
}

/** Stored answer JSON for quiz_answers.answer. */
export function answerToJson(answer: AnswerValue | undefined): Json {
  return (answer ?? null) as unknown as Json;
}
