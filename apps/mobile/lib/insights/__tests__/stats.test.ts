import { describe, expect, it } from "vitest";

import { session, task, TZ } from "../../planning/__tests__/fixtures";
import { computeInsightStats } from "../stats";

describe("insight stats", () => {
  const now = new Date("2026-12-21T18:00:00Z");
  it("counts completions, on-time rate, streak and focus minutes from real rows", () => {
    const s = computeInsightStats({
      now,
      timeZone: TZ,
      tasks: [
        task({ id: "a", title: "a", status: "completed", completed_at: "2026-12-21T10:00:00Z", due_date: "2026-12-22" }),
        task({ id: "b", title: "b", status: "completed", completed_at: "2026-12-20T10:00:00Z", due_date: "2026-12-19", subject_id: "m" }),
        task({ id: "c", title: "c", status: "completed", completed_at: "2026-12-10T10:00:00Z" }),
      ],
      sessions: [session({ id: "s", task_id: "b", starts_at: "2026-12-19T15:00:00Z", ends_at: "2026-12-19T15:45:00Z", status: "completed", actual_minutes: 45, completed_at: "2026-12-19T15:45:00Z" })],
    });
    expect(s.completedThisWeek).toBe(2);
    expect(s.completedLastWeek).toBe(1);
    expect(s.onTimeRate).toBe(0.5);
    expect(s.streakDays).toBe(3);
    expect(s.focusMinutesThisWeek).toBe(45);
    expect(s.focusBySubject).toEqual([{ subjectId: "m", minutes: 45 }]);
    expect(s.hasEnoughData).toBe(true);
  });
  it("reports not enough data for a new account", () => {
    expect(computeInsightStats({ now, timeZone: TZ, tasks: [], sessions: [] }).hasEnoughData).toBe(false);
  });
});
