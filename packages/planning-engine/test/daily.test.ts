import { describe, expect, it } from "vitest";
import { buildDailySummary } from "../src";
import { NOW, PREFS, at, event, session, task } from "./fixtures";

describe("buildDailySummary", () => {
  const tasks = [
    task("bio", { subjectId: "bio", dueDate: "2026-12-21", estimatedMinutes: 30 }),
    task("math", { dueDate: "2026-12-21", estimatedMinutes: 40 }),
    task("done", { dueDate: "2026-12-21", status: "completed", completedAt: at("2026-12-21", "11:00") }),
    task("later", { dueDate: "2026-12-29", estimatedMinutes: 60 }),
  ];

  it("counts, progress, prediction and recommendation before training", () => {
    const now = at("2026-12-21", "15:15");
    const s = buildDailySummary({
      now,
      tasks,
      sessions: [session("s1", "later", "2026-12-21", "20:00", "20:30")],
      events: [event("train", "2026-12-21", "16:00", "17:30")],
      preferences: PREFS,
    });
    expect(s).toMatchObject({ date: "2026-12-21", totalCount: 4, completedCount: 1, remainingCount: 3, remainingMinutes: 130, progressPercent: 25 });
    expect(s.plannedMinutesToday).toBe(30);
    expect(s.prediction.fitsToday).toBe(true);
    expect(s.nextAction.kind).toBe("do_task");
    expect(s.recommendation).not.toBeNull();
    expect(s.recommendation!.message).toEqual({
      key: "daily.recommendation.beforeEvent",
      params: { minutes: 45, taskId: s.recommendation!.taskId, eventType: "sports_training", eventId: "train" },
    });
    expect(s.recommendation!.minutes).toBeLessThanOrEqual(45);
    expect(s.headline.key).toBe("daily.headline.progress");
  });

  it("next action is the upcoming or running session", () => {
    const now = at("2026-12-21", "19:50");
    const up = buildDailySummary({ now, tasks, sessions: [session("s1", "math", "2026-12-21", "20:00", "20:40")], events: [], preferences: PREFS });
    expect(up.nextAction).toMatchObject({ kind: "start_session", sessionId: "s1", message: { key: "daily.next.startSession", params: { taskId: "math", time: "20:00" } } });
    const run = buildDailySummary({ now, tasks, sessions: [session("s1", "math", "2026-12-21", "19:30", "20:10", { status: "in_progress" })], events: [], preferences: PREFS });
    expect(run.nextAction.kind).toBe("continue_session");
  });

  it("all done / nothing due", () => {
    const done = buildDailySummary({ now: NOW, tasks: [tasks[2]!], sessions: [], events: [], preferences: PREFS });
    expect(done.nextAction.kind).toBe("all_done");
    expect(done.headline).toEqual({ key: "daily.headline.allDone", params: { count: 1 } });
    expect(done.progressPercent).toBe(100);
    const empty = buildDailySummary({ now: NOW, tasks: [], sessions: [], events: [], preferences: PREFS });
    expect(empty.headline.key).toBe("daily.headline.nothingDue");
    expect(empty.recommendation).toBeNull();
  });
});
