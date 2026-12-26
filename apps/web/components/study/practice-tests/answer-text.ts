import type { AnswerValue, PracticeQuestion, ScoredAnswer } from "@/lib/study/quiz";

type Translate = (k: string, v?: Record<string, string | number>) => string;

export function correctAnswerText(q: PracticeQuestion, st: Translate): string {
  const c = q.correct;
  switch (c.kind) {
    case "choice":
      return c.indexes.map((i) => q.options[i]).filter(Boolean).join(", ");
    case "boolean":
      return c.value ? st("tests.true") : st("tests.false");
    case "text":
      return c.accepted.join(" / ");
    case "number":
      return `${c.value}${c.unit ? ` ${c.unit}` : ""}`;
    case "matching":
      return c.pairs.map((p) => `${p.left} → ${p.right}`).join("; ");
    case "open":
      return c.sampleAnswer ?? "";
  }
}

export function answerText(q: PracticeQuestion, a: AnswerValue | undefined, st: (k: string) => string): string {
  if (!a) return "";
  switch (a.kind) {
    case "choice":
      return a.indexes.map((i) => q.options[i]).filter(Boolean).join(", ");
    case "boolean":
      return a.value ? st("tests.true") : st("tests.false");
    case "matching":
      return Object.entries(a.pairs)
        .filter(([, r]) => r)
        .map(([l, r]) => `${l} → ${r}`)
        .join("; ");
    default:
      return a.text;
  }
}

/** Points still waiting for an evaluation (open answers), excluded from the shown maximum. */
export const pendingMax = (scored: readonly ScoredAnswer[]) => scored.filter((s) => s.pointsAwarded === null).reduce((a, s) => a + s.maxPoints, 0);
