import { describe, expect, it } from "vitest";
import { dailySummary, nextLesson, topPriorities, upcomingAssessments } from "./overview";

const task = (o: Record<string, unknown>) => ({ status: "todo", task_type: "homework", due_date: null, estimated_minutes: null, progress_percent: 0, manual_priority: null, priority_level: null, completed_at: null, ...o }) as never;

describe("overview", () => {
  it("summarises the day", () => {
    const s = dailySummary({
      dueToday: [task({ id: "a", due_date: "2026-12-22", estimated_minutes: 60, progress_percent: 50 }), task({ id: "b", due_date: "2026-12-22" })],
      overdue: [task({ id: "c", due_date: "2026-12-20", estimated_minutes: 20 })],
      completedRecently: [task({ id: "d", status: "completed", due_date: "2026-12-22", completed_at: "2026-12-22T08:00:00Z" }), task({ id: "e", status: "completed", due_date: "2026-12-30", completed_at: "2026-12-22T08:00:00Z" })],
      today: "2026-12-22",
      timeZone: "Europe/Riga",
    });
    expect(s).toEqual({ total: 3, done: 1, remaining: 2, remainingMinutes: 50, unestimated: 1 });
  });
  it("orders priorities overdue → level → deadline", () => {
    const list = topPriorities(
      [task({ id: "low", priority_level: "low", due_date: "2026-12-23" }), task({ id: "late", due_date: "2026-12-01" }), task({ id: "crit", priority_level: "critical", due_date: "2026-12-29" }), task({ id: "manual", manual_priority: "high" })],
      "2026-12-22",
    );
    expect(list.map((t: { id: string }) => t.id)).toEqual(["late", "crit", "manual", "low"]);
  });
  it("finds upcoming assessments and the next lesson", () => {
    expect(upcomingAssessments([task({ id: "t", task_type: "test", due_date: "2026-12-28" }), task({ id: "h", due_date: "2026-12-28" }), task({ id: "far", task_type: "exam", due_date: "2027-03-01" })], "2026-12-22").map((t: { id: string }) => t.id)).toEqual(["t"]);
    const now = new Date("2026-12-22T07:00:00Z");
    const mk = (k: string, s: string, e: string) => ({ key: k, kind: "lesson", start: new Date(s), end: new Date(e) }) as never;
    expect(nextLesson([mk("a", "2026-12-22T06:30Z", "2026-12-22T07:10Z"), mk("b", "2026-12-22T07:20Z", "2026-12-22T08:00Z")], now)).toMatchObject({ inProgress: true });
  });
});
