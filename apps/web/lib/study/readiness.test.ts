import { describe, expect, it } from "vitest";
import { assessmentKind, daysUntil, estimateReadiness, revisionTarget } from "./readiness";

describe("revisionTarget", () => {
  it("prefers the plan, then the task estimate, then a labelled default", () => {
    expect(revisionTarget({ planMinutes: 200, taskEstimateMinutes: 90, kind: "test" })).toEqual({ minutes: 200, source: "plan" });
    expect(revisionTarget({ planMinutes: 0, taskEstimateMinutes: 90, kind: "test" })).toEqual({ minutes: 90, source: "task_estimate" });
    expect(revisionTarget({ kind: assessmentKind("exam") })).toEqual({ minutes: 300, source: "default" });
    expect(assessmentKind("homework")).toBe("other");
  });
});

describe("estimateReadiness", () => {
  const target = { minutes: 120, source: "default" as const };

  it("gives no estimate without evidence", () => {
    expect(estimateReadiness({ completedSessions: [], attemptPercents: [], target })).toEqual({
      status: "no_evidence",
      target,
      completedMinutes: 0,
      remainingMinutes: 120,
    });
  });

  it("caps time-only evidence because knowledge is unverified", () => {
    const r = estimateReadiness({ completedSessions: [{ minutes: 120 }, { minutes: 60 }], attemptPercents: [], target });
    expect(r).toMatchObject({ status: "estimate", score: 60, preparation: 1, practice: null, knowledgeVerified: false, remainingMinutes: 0, sessionCount: 2 });
  });

  it("combines preparation (40 %) and practice scores (60 %)", () => {
    const r = estimateReadiness({ completedSessions: [{ minutes: 60 }], attemptPercents: [80, 60], target });
    // 0.5 * 40 + 0.7 * 60 = 62
    expect(r).toMatchObject({ status: "estimate", score: 62, band: "on_track", practice: 0.7, attemptCount: 2, remainingMinutes: 60 });
  });

  it("works with practice only and clamps bad input", () => {
    const r = estimateReadiness({ completedSessions: [{ minutes: -5 }], attemptPercents: [140, Number.NaN], target });
    expect(r).toMatchObject({ status: "estimate", score: 60, preparation: 0, practice: 1, attemptCount: 1 });
  });

  it("counts days until the assessment", () => {
    expect(daysUntil("2026-03-10", "2026-03-01")).toBe(9);
    expect(daysUntil("2026-03-28", "2026-03-30")).toBe(-2);
  });
});
