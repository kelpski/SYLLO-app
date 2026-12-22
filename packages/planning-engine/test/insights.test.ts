import { describe, expect, it } from "vitest";
import { type HistorySession, type HistoryTask, generateInsights } from "../src";
import { NOW, TZ, at } from "./fixtures";

const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const ht = (id: string, over: Partial<HistoryTask>): HistoryTask => ({ id, subjectId: "math", type: "homework", estimatedMinutes: 40, actualMinutes: 50, completedAt: day(3), ...over });

describe("generateInsights", () => {
  it("needs enough data — no insights from little history", () => {
    expect(generateInsights({ now: NOW, timezone: TZ, tasks: [ht("1", {}), ht("2", {})] })).toEqual([]);
    expect(generateInsights({ now: NOW, timezone: TZ, tasks: [] })).toEqual([]);
  });

  it("detects an underestimated subject (≈25 % longer over 4 weeks)", () => {
    const tasks = [1, 2, 3, 4, 5].map((i) => ht(`m${i}`, { completedAt: day(i * 3) }));
    const res = generateInsights({ now: NOW, timezone: TZ, tasks });
    const u = res.find((x) => x.kind === "underestimatedSubject")!;
    expect(u.message).toEqual({ key: "insights.underestimatedSubject", params: { subjectId: "math", percent: 25, weeks: 4 } });
    expect(u.sampleSize).toBe(5);
    expect(res.find((x) => x.kind === "averageTime")!.message).toEqual({ key: "insights.averageTime", params: { type: "homework", minutes: 50 } });
  });

  it("ignores history outside the window", () => {
    const tasks = [1, 2, 3, 4, 5].map((i) => ht(`m${i}`, { completedAt: day(40 + i) }));
    expect(generateInsights({ now: NOW, timezone: TZ, tasks })).toEqual([]);
  });

  it("finds productive periods from session completion", () => {
    const sessions: HistorySession[] = [];
    for (let i = 1; i <= 6; i++) {
      const d = new Date(day(i));
      const date = d.toISOString().slice(0, 10);
      sessions.push({ id: `e${i}`, taskId: null, start: at(date, "18:00"), end: at(date, "18:45"), status: "completed" });
      sessions.push({ id: `a${i}`, taskId: null, start: at(date, "15:00"), end: at(date, "15:45"), status: i % 2 ? "missed" : "completed" });
    }
    const p = generateInsights({ now: NOW, timezone: TZ, tasks: [], sessions }).find((x) => x.kind === "productivePeriod")!;
    expect(p.message).toEqual({ key: "insights.productivePeriod", params: { period: "evening", percent: 100 } });
  });

  it("frequently postponed subjects and subjects needing more prep", () => {
    const tasks = [ht("p1", { subjectId: "chem", postponeCount: 3 }), ht("p2", { subjectId: "chem", postponeCount: 2 }), ht("p3", { subjectId: "bio", postponeCount: 1 })];
    const assessments = [
      { subjectId: "phys", grade: 5 },
      { subjectId: "phys", grade: 6 },
      { subjectId: "lit", grade: 9 },
      { subjectId: "lit", grade: 9 },
      { subjectId: "math", grade: 8 },
    ];
    const res = generateInsights({ now: NOW, timezone: TZ, tasks, assessments });
    expect(res.find((x) => x.kind === "frequentlyPostponed")!.message).toEqual({ key: "insights.frequentlyPostponed", params: { subjectId: "chem", count: 2 } });
    expect(res.filter((x) => x.kind === "subjectNeedsMorePrep").map((x) => x.subjectId)).toEqual(["phys"]);
  });
});
