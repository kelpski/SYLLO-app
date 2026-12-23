import { describe, expect, it } from "vitest";

import { moveSection, resolveDashboardLayout, serializeDashboardLayout, toggleSection, visibleSections } from "../dashboardLayout";
import { buildCalendarItems, preferencesToEngine } from "../mappers";
import { buildTodayModel } from "../today";
import { TZ, lesson, session, task } from "./fixtures";

describe("dashboard layout", () => {
  it("fills in defaults, drops unknown ids and keeps the overview visible", () => {
    const l = resolveDashboardLayout({ order: ["timeline", "bogus", "priorities", "timeline"], hidden: ["overview", "quickActions"] });
    expect(l.order.slice(0, 3)).toEqual(["timeline", "priorities", "overview"]);
    expect(l.order).toHaveLength(7);
    expect(l.hidden).toEqual(["quickActions"]);
    expect(visibleSections(l)).not.toContain("quickActions");
  });

  it("reorders and hides sections and preserves other clients' keys", () => {
    let l = resolveDashboardLayout(null);
    l = moveSection(l, "priorities", -1);
    expect(l.order.slice(0, 3)).toEqual(["overview", "priorities", "recommendation"]);
    expect(moveSection(l, "overview", -1)).toBe(l);
    l = toggleSection(l, "assessments");
    expect(visibleSections(l)).not.toContain("assessments");
    l = toggleSection(toggleSection(l, "overview"), "assessments");
    expect(l.hidden).toEqual([]);
    expect(serializeDashboardLayout(l, { web: { compact: true } })).toMatchObject({ web: { compact: true }, order: l.order, hidden: [] });
  });
});

describe("calendar items", () => {
  it("expands weekly lessons, recurring commitments and sessions in the student's timezone", () => {
    const items = buildCalendarItems({
      fromDate: "2026-12-21", // Monday
      days: 2,
      timeZone: TZ,
      now: new Date("2026-12-21T06:00:00Z"),
      lessons: [lesson({ id: "l1", weekday: 1, start_time: "08:30:00", end_time: "09:10:00" }), lesson({ id: "l2", weekday: 3, start_time: "08:30:00", end_time: "09:10:00" })],
      recurring: [
        {
          id: "r1", title: "Basketbols", rrule: "FREQ=WEEKLY;BYDAY=MO,TU", starts_on: "2026-09-01", start_time: "17:00:00", duration_minutes: 90,
          timezone: TZ, excluded_dates: ["2026-12-22"], event_type: "sports_training", is_protected: true, is_fixed: true, color: null,
          created_at: "", description: null, location: null, reminder_minutes: [], subject_id: null, until_date: null, updated_at: "", user_id: "u", version: 1,
        },
      ],
      events: [],
      overrides: [],
      sessions: [session({ id: "s1", task_id: "t1", starts_at: "2026-12-21T14:00:00Z", ends_at: "2026-12-21T14:40:00Z", title: "Esejas melnraksts" })],
    });
    expect(items.map((i) => i.id)).toEqual(["lesson:l1:2026-12-21", "session:s1", "rec:r1:2026-12-21"]);
    expect(items[0]!.start.toISOString()).toBe("2026-12-21T06:30:00.000Z");
    expect(items[1]!.movable).toBe(true);
  });
});

describe("today model", () => {
  it("ranks priorities, finds the next lesson and upcoming assessments locally", () => {
    const now = new Date("2026-12-21T07:00:00Z"); // 09:00 Riga
    const tasks = [
      task({ id: "a", title: "Eseja", due_date: "2026-12-21", estimated_minutes: 60 }),
      task({ id: "b", title: "Kontroldarbs", task_type: "test", due_date: "2026-12-23" }),
      task({ id: "c", title: "Lasīšana", due_date: null }),
      task({ id: "d", title: "Gatavs", status: "completed", completed_at: "2026-12-21T06:30:00Z" }),
    ];
    const items = buildCalendarItems({
      fromDate: "2026-12-21", days: 1, timeZone: TZ, now,
      lessons: [lesson({ id: "l1", weekday: 1, start_time: "08:30:00", end_time: "09:10:00" }), lesson({ id: "l2", weekday: 1, start_time: "09:20:00", end_time: "10:00:00", title: "Fizika" })],
      recurring: [], events: [], overrides: [], sessions: [],
    });
    const model = buildTodayModel({ now, timeZone: TZ, tasks, subtasksByTask: new Map(), sessions: [], items, preferences: preferencesToEngine(undefined, [], TZ) });
    expect(model.topTasks[0]!.id).toBe("a");
    expect(model.topTasks.map((t) => t.id)).not.toContain("d");
    expect(model.currentLesson?.sourceId).toBe("l1");
    expect(model.nextLesson?.title).toBe("Fizika");
    expect(model.upcomingAssessments.map((t) => t.id)).toEqual(["b"]);
    expect(model.completedToday).toBe(1);
    expect(model.allDone).toBe(false);
    expect(model.summary.nextAction.kind).toBe("do_task");
  });
});
