import { describe, expect, it } from "vitest";
import {
  computeAvailability,
  computePriorities,
  computePriority,
  explainPriority,
  nextPriorityChangeAt,
  shouldRecalculate,
  urgencyValue,
} from "../src";
import { NOW, PREFS, TZ, task } from "./fixtures";

const ctx = { now: NOW, timezone: TZ };
const keys = (r: { reasons: { key: string }[] } | null) => r?.reasons.map((x) => x.key) ?? [];

describe("priority engine", () => {
  it("excludes completed and archived tasks", () => {
    expect(computePriority(task("a", { status: "completed" }), ctx)).toBeNull();
    expect(computePriority(task("a", { status: "archived" }), ctx)).toBeNull();
  });

  it("factor weights sum to 1 and contributions sum to the score", () => {
    const r = computePriority(task("a"), ctx)!;
    expect(r.factors.map((f) => f.name)).toEqual([
      "deadlineUrgency",
      "timePressure",
      "academicImportance",
      "difficulty",
      "preparationProgress",
      "personalGoals",
    ]);
    expect(r.factors.reduce((s, f) => s + f.weight, 0)).toBeCloseTo(1, 5);
    expect(r.factors.reduce((s, f) => s + f.contribution, 0)).toBeCloseTo(r.score, 0);
    for (const f of r.factors) {
      expect(f.value).toBeGreaterThanOrEqual(0);
      expect(f.value).toBeLessThanOrEqual(1);
    }
  });

  it("urgency curve halves every halfLife days and is 1 when due", () => {
    expect(urgencyValue(0, 3)).toBe(1);
    expect(urgencyValue(-5, 3)).toBe(1);
    expect(urgencyValue(72, 3)).toBeCloseTo(0.5, 5);
    expect(urgencyValue(144, 3)).toBeCloseTo(0.25, 5);
    expect(urgencyValue(null, 3)).toBe(0);
  });

  it("homework due tomorrow, not started, is HIGH with explainable reasons", () => {
    const r = computePriority(task("a", { dueDate: "2026-12-22", estimatedMinutes: 60 }), { ...ctx, availableMinutes: 300 })!;
    expect(r.level).toBe("high");
    expect(keys(r)).toEqual(expect.arrayContaining(["priority.reason.dueTomorrow", "priority.reason.needsMinutes", "priority.reason.notStarted"]));
    expect(r.reasons.find((m) => m.key === "priority.reason.needsMinutes")?.params).toEqual({ minutes: 60 });
  });

  it("assessment tomorrow uses the assessment reason", () => {
    const r = computePriority(task("t", { type: "test", dueDate: "2026-12-22", estimatedMinutes: 120 }), { ...ctx, availableMinutes: 200 })!;
    expect(keys(r)).toContain("priority.reason.assessmentTomorrow");
    expect(keys(r)).toContain("priority.reason.highImportance");
    expect(["high", "critical"]).toContain(r.level);
  });

  it("overdue → CRITICAL", () => {
    const r = computePriority(task("a", { dueDate: "2026-12-18" }), ctx)!;
    expect(r.isOverdue).toBe(true);
    expect(r.level).toBe("critical");
    expect(r.reasons[0]).toEqual({ key: "priority.reason.overdue", params: { days: 3 } });
  });

  it("cannot fit into available time → CRITICAL with doesNotFit", () => {
    const r = computePriority(task("a", { dueDate: "2026-12-28", estimatedMinutes: 300 }), { ...ctx, availableMinutes: 120 })!;
    expect(r.fitsInAvailableTime).toBe(false);
    expect(r.level).toBe("critical");
    expect(r.reasons[0]).toEqual({ key: "priority.reason.doesNotFit", params: { neededMinutes: 300, availableMinutes: 120 } });
  });

  it("tasks without deadline are capped at MEDIUM unless manual", () => {
    const big = task("a", { dueDate: null, type: "exam", difficulty: 5, goalRelevance: 1, importance: 5 });
    const r = computePriority(big, ctx, { thresholds: { critical: 30, high: 20, medium: 10 } })!;
    expect(r.level).toBe("medium");
    expect(keys(r)).toContain("priority.reason.cappedNoDeadline");
    expect(keys(r)).toContain("priority.reason.noDeadline");
    const manual = computePriority({ ...big, manualPriority: "critical" }, ctx)!;
    expect(manual.level).toBe("critical");
  });

  it("manual override wins and the explanation says so", () => {
    const r = computePriority(task("a", { dueDate: "2026-12-18", manualPriority: "low" }), ctx)!;
    expect(r.level).toBe("low");
    expect(r.computedLevel).toBe("critical");
    expect(r.isManual).toBe(true);
    expect(r.reasons[0]).toEqual({ key: "priority.reason.manualOverride", params: { level: "low", computedLevel: "critical" } });
    expect(explainPriority(r).headline).toEqual({ key: "priority.headline.manual", params: { level: "low" } });
  });

  it("notes blocked dependencies without changing the level", () => {
    const t = task("b", { dependsOn: ["a", "c"] });
    const blocked = computePriority(t, { ...ctx, taskStatusById: { a: "todo", c: "completed" } })!;
    const free = computePriority({ ...t, dependsOn: [] }, ctx)!;
    expect(blocked.isBlocked).toBe(true);
    expect(blocked.blockedBy).toEqual(["a"]);
    expect(blocked.reasons.at(-1)).toEqual({ key: "priority.reason.blockedBy", params: { count: 1 } });
    expect(blocked.level).toBe(free.level);
  });

  it("partial progress lowers priority and is explained", () => {
    const a = computePriority(task("a", { estimatedMinutes: 60 }), ctx)!;
    const b = computePriority(task("a", { estimatedMinutes: 60, progressPercent: 75 }), ctx)!;
    expect(b.score).toBeLessThan(a.score);
    expect(b.remainingMinutes).toBe(15);
    expect(keys(b)).toContain("priority.reason.partlyDone");
  });

  it("personal goals add a small boost", () => {
    const a = computePriority(task("a"), ctx)!;
    const b = computePriority(task("a"), { ...ctx, goalSubjectIds: ["math"] })!;
    expect(b.score - a.score).toBeCloseTo(5, 0);
    expect(keys(b)).toContain("priority.reason.personalGoal");
  });

  it("weights are configurable", () => {
    const r = computePriority(task("a"), ctx, {
      weights: { deadlineUrgency: 1, timePressure: 0, academicImportance: 0, difficulty: 0, preparationProgress: 0, personalGoals: 0 },
    })!;
    expect(r.factors[0]!.weight).toBe(1);
    expect(r.score).toBeCloseTo(r.factors[0]!.value * 100, 0);
  });

  it("is deterministic", () => {
    const t = task("a", { dueDate: "2026-12-24", difficulty: 4 });
    expect(computePriority(t, ctx)).toEqual(computePriority(t, ctx));
  });
});

describe("computePriorities", () => {
  it("multiple tasks due at the same time compete symmetrically for free time", () => {
    const availability = computeAvailability({ from: "2026-12-21", to: "2026-12-22", preferences: PREFS, events: [], now: NOW });
    // Monday free 15:00–21:00 capped at 180 min; due Tue 23:59 → Tue also counts: 360 min.
    const tasks = [
      task("a", { dueDate: "2026-12-22", estimatedMinutes: 200 }),
      task("b", { dueDate: "2026-12-22", estimatedMinutes: 200 }),
    ];
    const res = computePriorities(tasks, ctx, { availability });
    expect(res.map((r) => r.level)).toEqual(["critical", "critical"]);
    expect(res.every((r) => !r.fitsInAvailableTime)).toBe(true);
    const ok = computePriorities([task("a", { dueDate: "2026-12-22", estimatedMinutes: 100 }), task("b", { dueDate: "2026-12-22", estimatedMinutes: 100 })], ctx, { availability });
    expect(ok.every((r) => r.fitsInAvailableTime)).toBe(true);
  });

  it("sorts by level, deadline, score, id and skips inactive tasks", () => {
    const res = computePriorities(
      [task("z", { dueDate: "2026-12-30" }), task("y", { dueDate: "2026-12-18" }), task("x", { status: "completed" }), task("w", { dueDate: null })],
      ctx,
    );
    expect(res.map((r) => r.taskId)).toEqual(["y", "z", "w"]);
  });
});

describe("explainPriority / recalculation", () => {
  it("sorts factors by contribution with message labels", () => {
    const e = explainPriority(computePriority(task("a", { dueDate: "2026-12-18" }), ctx)!);
    expect(e.headline.key).toBe("priority.headline.critical");
    expect(e.factors[0]!.name).toBe("deadlineUrgency");
    expect(e.factors[0]!.label).toEqual({ key: "priority.factor.deadlineUrgency", params: {} });
    for (let i = 1; i < e.factors.length; i++) expect(e.factors[i - 1]!.contribution).toBeGreaterThanOrEqual(e.factors[i]!.contribution);
  });

  it("nextPriorityChangeAt finds the next level crossing as time passes", () => {
    const t = task("a", { dueDate: "2027-01-10", estimatedMinutes: 30 });
    const c = { ...ctx, availableMinutes: 2000 };
    const before = computePriority(t, c)!;
    const at = nextPriorityChangeAt(t, c)!;
    expect(at.getTime()).toBeGreaterThan(NOW.getTime());
    const after = computePriority(t, { ...c, now: at })!;
    expect(after.level).not.toBe(before.level);
    const justBefore = computePriority(t, { ...c, now: new Date(at.getTime() - 120_000) })!;
    expect(justBefore.level).toBe(before.level);
  });

  it("nextPriorityChangeAt is null without deadline, for manual and critical tasks", () => {
    expect(nextPriorityChangeAt(task("a", { dueDate: null }), ctx)).toBeNull();
    expect(nextPriorityChangeAt(task("a", { manualPriority: "low" }), ctx)).toBeNull();
    expect(nextPriorityChangeAt(task("a", { dueDate: "2026-12-01" }), ctx)).toBeNull();
  });

  it("shouldRecalculate detects significant changes", () => {
    const a = computePriority(task("a"), ctx)!;
    expect(shouldRecalculate(a, a)).toBe(false);
    expect(shouldRecalculate(a, { ...a, score: a.score + 2 })).toBe(false);
    expect(shouldRecalculate(a, { ...a, score: a.score + 6 })).toBe(true);
    expect(shouldRecalculate(a, { ...a, level: "critical" })).toBe(true);
    expect(shouldRecalculate(a, null)).toBe(true);
    expect(shouldRecalculate(null, null)).toBe(false);
  });
});
