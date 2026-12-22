import { describe, expect, it } from "vitest";
import { type DurationSample, defaultEstimateMinutes, estimateDuration, progressFraction, remainingWorkMinutes, shrunkRatio } from "../src";
import { task } from "./fixtures";

const sample = (subjectId: string, type: DurationSample["type"], est: number, act: number): DurationSample => ({ subjectId, type, estimatedMinutes: est, actualMinutes: act });

describe("duration estimates", () => {
  it("defaults by type and difficulty", () => {
    expect(defaultEstimateMinutes("homework")).toBe(30);
    expect(defaultEstimateMinutes("homework", 5)).toBe(50);
    expect(defaultEstimateMinutes("exam", 1)).toBe(145);
    expect(estimateDuration({ type: "reading" })).toEqual({ minutes: 30, basis: "default", sampleSize: 0, ratio: 1, pool: null });
  });

  it("personalises with shrinkage toward 1.0", () => {
    const hist = [sample("math", "homework", 30, 45), sample("math", "homework", 40, 60), sample("math", "homework", 20, 30)];
    const r = estimateDuration({ type: "homework", subjectId: "math", baseMinutes: 40 }, hist);
    expect(r.basis).toBe("personalised");
    expect(r.pool).toBe("subject_type");
    expect(r.sampleSize).toBe(3);
    // raw ratio 1.5; shrunk with prior 3 over 3 samples → exp(ln1.5/2) ≈ 1.22
    expect(r.ratio).toBeCloseTo(Math.sqrt(1.5), 2);
    expect(r.minutes).toBe(50);
    expect(shrunkRatio([], 3)).toBe(1);
  });

  it("falls back to broader pools and to default below min samples", () => {
    const hist = [sample("bio", "homework", 30, 60), sample("lit", "homework", 30, 60), sample("chem", "homework", 30, 60)];
    expect(estimateDuration({ type: "homework", subjectId: "math" }, hist).pool).toBe("type");
    expect(estimateDuration({ type: "test", subjectId: "math" }, hist).basis).toBe("default");
  });

  it("ignores invalid samples and clamps outliers", () => {
    const hist = [sample("m", "homework", 0, 30), sample("m", "homework", 10, 1000), sample("m", "homework", 10, 1000), sample("m", "homework", 10, 1000)];
    const r = estimateDuration({ type: "homework", subjectId: "m", baseMinutes: 30 }, hist);
    expect(r.sampleSize).toBe(3);
    expect(r.ratio).toBeLessThanOrEqual(2.5);
  });
});

describe("remaining work", () => {
  it("uses progress %, subtasks, actual minutes, with a floor", () => {
    expect(remainingWorkMinutes(task("a", { estimatedMinutes: 100, progressPercent: 40 }))).toBe(60);
    expect(remainingWorkMinutes(task("a", { estimatedMinutes: 100, actualMinutes: 30 }))).toBe(70);
    expect(remainingWorkMinutes(task("a", { estimatedMinutes: 100, actualMinutes: 130 }))).toBe(10);
    expect(remainingWorkMinutes(task("a", { status: "completed" }))).toBe(0);
    const sub = task("a", { estimatedMinutes: 60, subtasks: [{ id: "1", estimatedMinutes: 20, completed: true }, { id: "2", estimatedMinutes: 40, completed: false }] });
    expect(progressFraction(sub)).toBeCloseTo(1 / 3, 5);
    expect(remainingWorkMinutes(sub)).toBe(40);
    expect(remainingWorkMinutes(task("a", { estimatedMinutes: null, type: "homework" }))).toBe(30);
  });
});
