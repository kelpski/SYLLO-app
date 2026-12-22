import { describe, expect, it } from "vitest";
import {
  type GradeEntry,
  assessmentImpact,
  convertGrade,
  lv10ToPercentage,
  percentageToLv10,
  requiredGradeForTarget,
  roundGrade,
  simulateAverage,
  weightedAverage,
} from "../src";

const g = (id: string, value: number, over: Partial<GradeEntry> = {}): GradeEntry => ({ id, value, scale: "lv_10", ...over });

describe("grade conversion & rounding", () => {
  it("converts between percentage and LV 1–10", () => {
    expect(percentageToLv10(100)).toBe(10);
    expect(percentageToLv10(95)).toBe(10);
    expect(percentageToLv10(94.9)).toBe(9);
    expect(percentageToLv10(58)).toBe(6);
    expect(percentageToLv10(0)).toBe(1);
    expect(lv10ToPercentage(10)).toBe(97.5);
    expect(convertGrade(8, "lv_10", "lv_10")).toBe(8);
  });
  it("rounds half up by default", () => {
    expect(roundGrade(7.5)).toBe(8);
    expect(roundGrade(7.49)).toBe(7);
    expect(roundGrade(7.5, "floor")).toBe(7);
    expect(roundGrade(7.1, "ceil")).toBe(8);
    expect(roundGrade(7.37, "none")).toBe(7.37);
  });
});

describe("weightedAverage", () => {
  it("averages summative grades, excludes formative by default and excluded grades", () => {
    const grades = [g("1", 8), g("2", 6), g("3", 3, { kind: "formative" }), g("4", 1, { excluded: true })];
    expect(weightedAverage(grades)).toMatchObject({ average: 7, rounded: 7, count: 2 });
    expect(weightedAverage(grades, { includeFormative: true })).toMatchObject({ average: 5.67, rounded: 6, count: 3 });
  });
  it("supports per-grade weights and percentages", () => {
    const grades = [g("1", 9, { weight: 2 }), g("2", 6), g("3", 80, { scale: "percentage" })];
    // 80 % → 8 on LV scale: (18 + 6 + 8) / 4 = 8
    expect(weightedAverage(grades).average).toBe(8);
    // LV → % uses band midpoints: 10 → 97.5, 6 → 62.5
    expect(weightedAverage([g("a", 10), g("b", 6)], { targetScale: "percentage" }).average).toBe(
      (lv10ToPercentage(10) + lv10ToPercentage(6)) / 2,
    );
  });
  it("supports categories with weights", () => {
    const grades = [g("1", 10, { categoryId: "tests" }), g("2", 8, { categoryId: "tests" }), g("3", 5, { categoryId: "hw" })];
    const r = weightedAverage(grades, { categories: [{ id: "tests", weight: 0.7 }, { id: "hw", weight: 0.3 }] });
    expect(r.average).toBe(7.8);
    expect(r.byCategory.map((c) => [c.categoryId, c.average])).toEqual([["hw", 5], ["tests", 9]]);
  });
  it("filters by term and handles empty input", () => {
    const grades = [g("1", 9, { termId: "t1" }), g("2", 5, { termId: "t2" })];
    expect(weightedAverage(grades, { termId: "t1" }).average).toBe(9);
    expect(weightedAverage([])).toMatchObject({ average: null, rounded: null, count: 0 });
  });
});

describe("grade simulator", () => {
  const grades = [g("1", 7), g("2", 6), g("3", 8)];
  it("projects the average with hypothetical grades", () => {
    const s = simulateAverage(grades, [g("h", 10)]);
    expect(s.current.average).toBe(7);
    expect(s.projected.average).toBe(7.75);
    expect(s.delta).toBe(0.75);
  });
  it("required grade for a target (rounded term grade)", () => {
    // need rounded ≥ 8 → raw ≥ 7.5 → (21 + x) / 4 ≥ 7.5 → x ≥ 9
    expect(requiredGradeForTarget(8, grades, [{ weight: 1 }])).toEqual({ requiredGrade: 9, achievable: true, alreadyAchieved: false });
    // two upcoming: (21 + 2x)/5 ≥ 7.5 → x ≥ 8.25 → 9
    expect(requiredGradeForTarget(8, grades, [{}, {}]).requiredGrade).toBe(9);
    expect(requiredGradeForTarget(10, grades, [{ weight: 1 }])).toEqual({ requiredGrade: null, achievable: false, alreadyAchieved: false });
    expect(requiredGradeForTarget(6, grades, [{ weight: 1 }])).toMatchObject({ requiredGrade: 1, alreadyAchieved: true });
    expect(requiredGradeForTarget(8, grades, [{ weight: 1 }], { targetIsRounded: false }).requiredGrade).toBeNull();
    expect(requiredGradeForTarget(7.5, grades, [{ weight: 1 }], { targetIsRounded: false }).requiredGrade).toBe(9);
  });
  it("effect of an upcoming assessment for each grade", () => {
    const rows = assessmentImpact(grades, { weight: 2 });
    expect(rows).toHaveLength(10);
    expect(rows[9]).toMatchObject({ grade: 10, projectedAverage: 8.2, projectedRounded: 8 });
    expect(rows[0]!.delta).toBeLessThan(0);
  });
});
