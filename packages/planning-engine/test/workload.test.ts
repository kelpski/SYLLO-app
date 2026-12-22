import { describe, expect, it } from "vitest";
import { forecastWorkload, predictFinishTime, pressureOf, recommendForFreeTime } from "../src";
import { NOW, PREFS, TZ, at, event, session, task } from "./fixtures";

describe("forecastWorkload", () => {
  const tasks = [task("a", { subjectId: "math", dueDate: "2026-12-28" }), task("b", { subjectId: "bio", dueDate: "2026-12-28" }), task("t1", { type: "test", dueDate: "2026-12-23" }), task("t2", { type: "exam", dueDate: "2026-12-23" })];
  const sessions = [
    session("s1", "a", "2026-12-21", "15:00", "15:50"),
    session("s2", "a", "2026-12-21", "16:00", "16:50"),
    session("s3", "b", "2026-12-21", "17:00", "17:50"),
    session("s4", "b", "2026-12-21", "18:00", "18:20"),
    session("s5", "b", "2026-12-22", "15:00", "15:30", { locked: true }),
  ];
  const f = forecastWorkload({ now: NOW, tasks, events: [], sessions, preferences: PREFS, days: 7 });

  it("sums planned minutes per day and subject", () => {
    expect(f.days[0]).toMatchObject({ date: "2026-12-21", plannedMinutes: 170, capMinutes: 180, pressure: "high" });
    expect(f.days[0]!.bySubject).toEqual({ math: 100, bio: 70 });
    expect(f.totalPlannedMinutes).toBe(200);
    expect(f.bySubject).toEqual({ math: 100, bio: 100 });
    expect(f.weeks).toEqual([{ weekStart: "2026-12-21", plannedMinutes: 200, capMinutes: 7 * 180 }]);
  });

  it("flags high-pressure days (incl. two assessments the next day)", () => {
    expect(f.highPressureDays).toEqual(["2026-12-21", "2026-12-22"]);
    expect(f.days[1]!.assessmentsNextDay).toBe(2);
    expect(f.days[1]!.message!.key).toBe("workload.day.highPressure");
  });

  it("suggests moving flexible sessions to lighter days before the deadline", () => {
    expect(f.suggestions.length).toBeGreaterThan(0);
    const s = f.suggestions[0]!;
    expect(s.fromDate).toBe("2026-12-21");
    expect(s.toDate > "2026-12-21" && s.toDate < "2026-12-28").toBe(true);
    expect(s.message.key).toBe("workload.suggestion.moveSession");
    expect(f.suggestions.some((x) => x.sessionId === "s5")).toBe(false);
  });

  it("pressure thresholds", () => {
    expect(pressureOf(0, 180)).toBe("low");
    expect(pressureOf(80, 180)).toBe("normal");
    expect(pressureOf(160, 180)).toBe("high");
    expect(pressureOf(200, 180)).toBe("overloaded");
    expect(pressureOf(10, 0)).toBe("overloaded");
  });

  it("empty input", () => {
    const e = forecastWorkload({ now: NOW, tasks: [], events: [], sessions: [], preferences: PREFS });
    expect(e.totalPlannedMinutes).toBe(0);
    expect(e.suggestions).toEqual([]);
    expect(e.days).toHaveLength(7);
  });
});

describe("predictFinishTime", () => {
  it("start now → finish by HH:mm with breaks", () => {
    const now = at("2026-12-21", "15:00");
    const p = predictFinishTime({ now, tasks: [task("a", { estimatedMinutes: 60 }), task("b", { estimatedMinutes: 30 })], events: [], preferences: PREFS });
    // 50 min + 10 break + 40 → 16:40
    expect(p.finishTime).toBe("16:40");
    expect(p.breaks).toBe(1);
    expect(p.fitsToday).toBe(true);
    expect(p.message).toEqual({ key: "freeTime.finishBy", params: { time: "16:40", minutes: 90, freeAfterMinutes: 260 } });
  });

  it("works around events (training) and reports overflow", () => {
    const now = at("2026-12-21", "15:00");
    const ev = [event("train", "2026-12-21", "16:00", "20:30")];
    // 15:00–15:50 work, 10 min break, training 16:00–20:30, 20:30–21:00 work → 80 minutes fit
    const p = predictFinishTime({ now, tasks: [task("a", { estimatedMinutes: 80 })], events: ev, preferences: PREFS });
    expect(p.finishTime).toBe("21:00");
    const q = predictFinishTime({ now, tasks: [task("a", { estimatedMinutes: 200 })], events: ev, preferences: PREFS });
    expect(q.fitsToday).toBe(false);
    expect(q.message.key).toBe("freeTime.notToday");
    expect(q.overflowMinutes).toBeGreaterThan(0);
  });

  it("nothing left", () => {
    const p = predictFinishTime({ now: NOW, tasks: [], events: [], preferences: PREFS });
    expect(p.message.key).toBe("freeTime.nothingLeft");
  });
});

describe("recommendForFreeTime", () => {
  const tasks = [
    task("urgent", { dueDate: "2026-12-22", estimatedMinutes: 20 }),
    task("big", { dueDate: "2026-12-23", estimatedMinutes: 120, subtasks: [
      { id: "s1", estimatedMinutes: 15, completed: true },
      { id: "s2", estimatedMinutes: 25, completed: false },
      { id: "s3", estimatedMinutes: 60, completed: false },
    ] }),
    task("essay", { dueDate: "2026-12-24", estimatedMinutes: 200 }),
  ];
  it("fills free minutes by priority with whole tasks, subtasks and partial progress", () => {
    const r = recommendForFreeTime({ freeMinutes: 70, tasks, now: NOW, timezone: TZ });
    expect(r.map((x) => [x.taskId, x.kind, x.minutes])).toEqual([
      ["urgent", "complete", 20],
      ["big", "subtask", 25],
      ["essay", "partial", 25],
    ]);
    expect(r[1]!.subtaskIds).toEqual(["s2"]);
    expect(r[2]!.reason).toEqual({ key: "quick.reason.partialProgress", params: { minutes: 25, remainingAfter: 175 } });
  });

  it("skips blocked tasks and handles tiny windows", () => {
    expect(recommendForFreeTime({ freeMinutes: 3, tasks, now: NOW, timezone: TZ })).toEqual([]);
    const r = recommendForFreeTime({ freeMinutes: 30, tasks: [task("b", { dependsOn: ["a"] }), task("a", { estimatedMinutes: 10 })], now: NOW, timezone: TZ });
    expect(r.map((x) => x.taskId)).toEqual(["a"]);
  });
});
