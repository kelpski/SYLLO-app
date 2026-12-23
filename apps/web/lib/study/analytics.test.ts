import { describe, expect, it } from "vitest";
import {
  completionTrend,
  dailyWorkload,
  durationAccuracy,
  minutesBySubject,
  monthHeatmap,
  preparationProgress,
  resolveRange,
  sessionMinutes,
  studyByDay,
  summarize,
  type SessionLike,
  type TaskLike,
} from "./analytics";
import type { IsoDate } from "../time";

const TZ = "Europe/Riga";
const d = (s: string) => s as IsoDate;

const task = (over: Partial<TaskLike>): TaskLike => ({
  id: "t",
  title: "Task",
  subject_id: null,
  task_type: "homework",
  status: "todo",
  due_date: null,
  completed_at: null,
  estimated_minutes: null,
  actual_minutes: null,
  progress_percent: 0,
  ...over,
});

const session = (over: Partial<SessionLike>): SessionLike => ({
  id: "s",
  task_id: null,
  subject_id: null,
  starts_at: "2026-03-03T14:00:00Z",
  ends_at: "2026-03-03T15:00:00Z",
  status: "completed",
  planned_minutes: 60,
  actual_minutes: null,
  ...over,
});

describe("ranges", () => {
  it("resolves presets", () => {
    expect(resolveRange("today", d("2026-03-04"))).toEqual({ from: "2026-03-04", to: "2026-03-04" });
    expect(resolveRange("week", d("2026-03-04"))).toEqual({ from: "2026-03-02", to: "2026-03-08" }); // Wed → Mon..Sun
    expect(resolveRange("week", d("2026-03-04"), { weekStart: 7 })).toEqual({ from: "2026-03-01", to: "2026-03-07" });
    expect(resolveRange("month", d("2026-02-10"))).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(resolveRange("custom", d("2026-03-04"), { custom: { from: d("2026-03-10"), to: d("2026-03-01") } })).toEqual({ from: "2026-03-01", to: "2026-03-10" });
    expect(resolveRange("term", d("2026-03-04"), { term: { from: d("2026-01-05"), to: d("2026-05-29") } }).from).toBe("2026-01-05");
  });
});

describe("study time", () => {
  it("uses actual minutes, else planned for completed sessions", () => {
    expect(sessionMinutes(session({ actual_minutes: 35 }))).toBe(35);
    expect(sessionMinutes(session({}))).toBe(60);
    expect(sessionMinutes(session({ status: "missed" }))).toBe(0);
  });

  it("attributes sessions to the local day (late evening UTC is next day in Riga)", () => {
    const days = studyByDay([session({ starts_at: "2026-03-03T22:30:00Z", actual_minutes: 20 })], { from: d("2026-03-03"), to: d("2026-03-04") }, TZ);
    expect(days).toEqual([
      { date: "2026-03-03", minutes: 0 },
      { date: "2026-03-04", minutes: 20 },
    ]);
  });
});

describe("summarize", () => {
  const range = { from: d("2026-03-02"), to: d("2026-03-08") };
  const tasks = [
    task({ id: "a", status: "completed", due_date: "2026-03-04", completed_at: "2026-03-03T10:00:00Z", estimated_minutes: 30, actual_minutes: 45 }),
    task({ id: "b", status: "completed", due_date: "2026-03-02", completed_at: "2026-03-03T10:00:00Z" }),
    task({ id: "c", status: "completed", completed_at: "2026-03-05T10:00:00Z" }),
    task({ id: "o", status: "todo", due_date: "2026-03-01" }),
    task({ id: "u", status: "in_progress", due_date: "2026-03-06", estimated_minutes: 100, progress_percent: 40 }),
    task({ id: "x", status: "todo", due_date: "2026-03-01", deleted_at: "2026-03-02T00:00:00Z" }),
  ];
  const sessions = [session({ actual_minutes: 50 }), session({ id: "p", status: "planned", starts_at: "2026-03-05T14:00:00Z", planned_minutes: 30 })];

  it("computes headline metrics from rows", () => {
    const m = summarize({ tasks, sessions, range, today: d("2026-03-04"), timeZone: TZ });
    expect(m.tasksCompleted).toBe(3);
    expect(m.onTimeRate).toBe(0.5);
    expect(m.onTimeBase).toBe(2);
    expect(m.overdueCount).toBe(1); // deleted task ignored
    expect(m.studyMinutes).toBe(50);
    expect(m.averageDailyMinutes).toBe(17); // 50 over Mon–Wed
    expect(m.activeDays).toBe(1);
    expect(m.upcoming).toEqual({ taskCount: 1, estimatedMinutes: 60, plannedSessionMinutes: 30, days: 7 });
  });

  it("aggregates subjects, durations, workload and trends", () => {
    const subj = minutesBySubject(
      [session({ subject_id: "math", actual_minutes: 30 }), session({ task_id: "u", actual_minutes: 10 }), session({ actual_minutes: 10 })],
      [task({ id: "u", subject_id: "bio" })],
      range,
      TZ,
    );
    expect(subj.map((s) => [s.subjectId, s.minutes])).toEqual([
      ["math", 30],
      ["bio", 10],
      [null, 10],
    ]);
    const acc = durationAccuracy(tasks, range, TZ);
    expect(acc.points).toHaveLength(1);
    expect(acc.ratio).toBe(1.5);
    const wl = dailyWorkload(tasks, sessions, { from: d("2026-03-05"), to: d("2026-03-06") }, TZ);
    expect(wl).toEqual([
      { date: "2026-03-05", dueMinutes: 0, dueCount: 0, plannedMinutes: 30 },
      { date: "2026-03-06", dueMinutes: 60, dueCount: 1, plannedMinutes: 0 },
    ]);
    const trend = completionTrend(tasks, sessions, range, TZ);
    expect(trend.unit).toBe("day");
    expect(trend.buckets.find((b) => b.start === "2026-03-03")).toMatchObject({ completed: 2, onTime: 1, studyMinutes: 50 });
    expect(completionTrend(tasks, sessions, { from: d("2026-02-01"), to: d("2026-03-31") }, TZ).unit).toBe("week");
  });

  it("builds a month heatmap and preparation progress", () => {
    const cells = monthHeatmap([session({ actual_minutes: 40 }), session({ starts_at: "2026-03-10T10:00:00Z", actual_minutes: 10 })], d("2026-03-15"), TZ);
    expect(cells).toHaveLength(31);
    expect(cells.find((c) => c.date === "2026-03-03")).toMatchObject({ minutes: 40, level: 4, weekday: 2 });
    expect(cells.find((c) => c.date === "2026-03-10")?.level).toBe(1);
    expect(cells.find((c) => c.date === "2026-03-11")?.level).toBe(0);
    expect(preparationProgress([task({ task_type: "test", due_date: "2026-03-10", progress_percent: 50 })], d("2026-03-04"))).toEqual({ average: 50, count: 1 });
    expect(preparationProgress([], d("2026-03-04")).average).toBeNull();
  });
});
