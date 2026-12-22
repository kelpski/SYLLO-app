import { describe, expect, it } from "vitest";
import { buildRecoveryPlan, detectConflicts } from "../src";
import { NOW, PREFS, task } from "./fixtures";

describe("buildRecoveryPlan", () => {
  const tasks = [
    task("quick", { dueDate: "2026-12-19", estimatedMinutes: 20 }),
    task("old", { dueDate: "2026-12-10", estimatedMinutes: 60 }),
    task("overdue", { dueDate: "2026-12-20", estimatedMinutes: 90 }),
    task("soon", { dueDate: "2026-12-23", estimatedMinutes: 45 }),
    task("huge", { dueDate: "2026-12-22", estimatedMinutes: 900 }),
    task("someday", { dueDate: null, estimatedMinutes: 60, type: "reading" }),
    task("far", { dueDate: "2027-02-01" }),
    task("done", { status: "completed", dueDate: "2026-12-15" }),
  ];
  const plan = buildRecoveryPlan({ now: NOW, tasks, events: [], preferences: PREFS });
  const action = (id: string) => plan.triage.find((t) => t.taskId === id)?.action;

  it("triages overdue and upcoming work", () => {
    expect(action("quick")).toBe("do_now");
    expect(action("old")).toBe("ask_teacher");
    expect(action("overdue")).toBe("schedule");
    expect(action("soon")).toBe("schedule");
    expect(action("huge")).toBe("ask_teacher");
    expect(action("someday")).toBe("defer");
    expect(action("far")).toBeUndefined();
    expect(action("done")).toBeUndefined();
    expect(plan.triage[0]!.action).toBe("do_now");
  });

  it("lists items needing deadline clarification", () => {
    expect(plan.needsClarification.map((t) => t.taskId).sort()).toEqual(["huge", "old"]);
    expect(plan.triage.find((t) => t.taskId === "old")!.reason).toEqual({ key: "recovery.reason.longOverdue", params: { days: 11 } });
  });

  it("builds a realistic, conflict-free plan without deferred items", () => {
    expect(plan.schedule.sessions.some((s) => s.taskId === "someday")).toBe(false);
    expect(plan.schedule.sessions.some((s) => s.taskId === "quick")).toBe(true);
    expect(detectConflicts({ events: [], sessions: plan.schedule.sessions, preferences: PREFS }).filter((c) => c.severity === "error")).toEqual([]);
    expect(plan.summary.key).toBe("recovery.summary");
    expect(plan.overdueCount).toBe(3);
  });

  it("empty input", () => {
    const p = buildRecoveryPlan({ now: NOW, tasks: [], events: [], preferences: PREFS });
    expect(p.triage).toEqual([]);
    expect(p.summary.params).toMatchObject({ overdueCount: 0, totalMinutes: 0 });
  });
});
