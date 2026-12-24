import { describe, expect, it } from "vitest";

import { lesson, session, task, TZ } from "../../planning/__tests__/fixtures";
import { buildCalendarItems } from "../../planning/mappers";
import { planLocalNotifications, preferencesForPlanner } from "../plan";

describe("local notification scheduling", () => {
  const now = new Date("2026-12-21T12:00:00Z"); // 14:00 Riga
  const prefs = preferencesForPlanner(undefined, []);
  const base = {
    now,
    timeZone: TZ,
    locale: "lv" as const,
    preferences: prefs,
    tasks: [task({ id: "t1", title: "Vēstures referāts", due_date: "2026-12-22" })],
    sessions: [session({ id: "s1", task_id: "t1", title: "Referāts", starts_at: "2026-12-21T15:00:00Z", ends_at: "2026-12-21T15:40:00Z" })],
    lessons: buildCalendarItems({ fromDate: "2026-12-21", days: 2, timeZone: TZ, now, lessons: [lesson({ id: "l", weekday: 2, start_time: "08:30:00", end_time: "09:10:00" })], recurring: [], events: [], overrides: [], sessions: [] }),
    subjects: new Map(),
    existing: [],
  };

  it("schedules a study-session reminder before the session with deep link and actions", () => {
    const plan = planLocalNotifications(base);
    const reminder = plan.schedule.find((s) => s.category === "study_session_reminder");
    expect(reminder).toBeDefined();
    expect(reminder!.fireAt.toISOString()).toBe("2026-12-21T14:50:00.000Z");
    expect(reminder!.deepLink.startsWith("zerrlo://")).toBe(true);
    expect(reminder!.categoryIdentifier).toBe("session");
    expect(plan.schedule.some((s) => s.category === "homework_deadline")).toBe(true);
  });

  it("does not reschedule what the OS already has and cancels obsolete reminders", () => {
    const first = planLocalNotifications(base);
    const existing = first.schedule.map((s) => ({ identifier: s.identifier, fireAt: s.fireAt.toISOString(), category: s.category }));
    const again = planLocalNotifications({ ...base, existing });
    expect(again.schedule).toEqual([]);
    const done = planLocalNotifications({ ...base, existing, tasks: [{ ...base.tasks[0]!, status: "completed", completed_at: now.toISOString() }] });
    expect(done.cancel.length).toBeGreaterThan(0);
  });

  it("respects disabled categories from notification_preferences", () => {
    const off = preferencesForPlanner(undefined, [
      { category: "study_session_reminder", enabled: false, channel_push: true, channel_email: false, created_at: "", id: "x", lead_minutes: null, respect_quiet_hours: true, updated_at: "", user_id: "u", version: 1 },
    ]);
    const plan = planLocalNotifications({ ...base, preferences: off });
    expect(plan.schedule.some((s) => s.category === "study_session_reminder")).toBe(false);
  });
});
