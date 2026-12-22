import { describe, expect, it } from "vitest";
import { buildCalendarItems, detectConflicts, layoutDay, type CalendarSources } from "./items";

const base: CalendarSources = { events: [], recurring: [], overrides: [], lessons: [], sessions: [], deadlines: [], subjects: [] };
const range = { from: "2026-12-21", to: "2026-12-27", timeZone: "Europe/Riga" };

describe("calendar items", () => {
  it("expands the weekly timetable and recurring series in local time", () => {
    const items = buildCalendarItems(
      {
        ...base,
        subjects: [{ id: "s1", name: "Matemātika", color: "#6366F1" } as never],
        lessons: [{ id: "l1", weekday: 2, start_time: "08:30:00", end_time: "09:10:00", subject_id: "s1", title: null, room: "204", week_parity: "every", valid_from: null, valid_until: null } as never],
        recurring: [{ id: "r1", rrule: "FREQ=WEEKLY;BYDAY=TU,TH", starts_on: "2026-09-01", start_time: "18:00", duration_minutes: 90, timezone: "Europe/Riga", title: "Bokss", excluded_dates: [], until_date: null, event_type: "sports_training", subject_id: null, color: null, is_fixed: true, location: null } as never],
      },
      range,
    );
    const lesson = items.find((i) => i.kind === "lesson")!;
    expect(lesson.title).toBe("Matemātika");
    expect(lesson.start.toISOString()).toBe("2026-12-22T06:30:00.000Z");
    expect(lesson.color).toBe("#6366F1");
    expect(items.filter((i) => i.kind === "recurring").map((i) => i.date)).toEqual(["2026-12-22", "2026-12-24"]);
  });

  it("applies cancelled overrides", () => {
    const items = buildCalendarItems(
      {
        ...base,
        recurring: [{ id: "r1", rrule: "FREQ=DAILY", starts_on: "2026-12-21", start_time: "18:00", duration_minutes: 60, timezone: "Europe/Riga", title: "X", excluded_dates: [], until_date: "2026-12-22", event_type: "custom", subject_id: null, color: null, is_fixed: true, location: null } as never],
        overrides: [{ recurring_event_id: "r1", recurrence_id: "2026-12-21T16:00:00Z", is_cancelled: true } as never],
      },
      range,
    );
    expect(items.map((i) => i.date)).toEqual(["2026-12-22"]);
  });

  it("detects overlaps and lays them out side by side", () => {
    const mk = (key: string, s: string, e: string) => ({ key, kind: "event", title: key, start: new Date(s), end: new Date(e), allDay: false, eventType: "custom" }) as never;
    const items = [mk("a", "2026-12-22T10:00Z", "2026-12-22T11:00Z"), mk("b", "2026-12-22T10:30Z", "2026-12-22T11:30Z"), mk("c", "2026-12-22T12:00Z", "2026-12-22T13:00Z")];
    const conflicts = detectConflicts(items);
    expect(conflicts.get("a")).toEqual(["b"]);
    expect(conflicts.has("c")).toBe(false);
    const layout = layoutDay(items);
    expect(layout.get("a")).toEqual({ column: 0, columns: 2 });
    expect(layout.get("b")).toEqual({ column: 1, columns: 2 });
    expect(layout.get("c")).toEqual({ column: 0, columns: 1 });
  });
});
