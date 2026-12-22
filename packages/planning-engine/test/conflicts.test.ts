import { describe, expect, it } from "vitest";
import { detectConflicts, isPlanValid } from "../src";
import { PREFS, event, session, task } from "./fixtures";

describe("detectConflicts", () => {
  it("finds overlaps between events, sessions and both", () => {
    const events = [event("e1", "2026-12-21", "16:00", "17:00"), event("e2", "2026-12-21", "16:30", "17:30", { type: "personal_appointment" })];
    const sessions = [session("s1", "a", "2026-12-21", "16:45", "17:15"), session("s2", "a", "2026-12-21", "17:10", "17:40")];
    const c = detectConflicts({ events, sessions, preferences: PREFS });
    expect(c.map((x) => x.kind).sort()).toEqual(["events_overlap", "session_overlaps_event", "session_overlaps_event", "session_overlaps_event", "sessions_overlap"].sort());
    expect(c.find((x) => x.kind === "events_overlap")!.message).toEqual({ key: "conflict.eventsOverlap", params: { minutes: 30 } });
    expect(isPlanValid({ events, sessions, preferences: PREFS })).toBe(false);
  });

  it("touching intervals are not conflicts; non-blocking events are ignored", () => {
    const events = [event("e1", "2026-12-21", "16:00", "17:00"), event("allday", "2026-12-21", "00:00", "23:59", { allDay: true })];
    const sessions = [session("s1", "a", "2026-12-21", "17:00", "17:30")];
    expect(detectConflicts({ events, sessions, preferences: PREFS })).toEqual([]);
  });

  it("sessions during sleep and after the deadline", () => {
    const sessions = [session("late", "a", "2026-12-21", "22:00", "23:00"), session("after", "b", "2026-12-23", "16:00", "16:30")];
    const tasks = [task("a", { dueDate: "2026-12-25" }), task("b", { dueDate: "2026-12-22" })];
    const c = detectConflicts({ events: [], sessions, tasks, preferences: PREFS });
    expect(c.find((x) => x.kind === "session_in_sleep")!.message).toEqual({ key: "conflict.sessionInSleep", params: { minutes: 30 } });
    expect(c.find((x) => x.kind === "session_after_deadline")!.itemIds).toEqual(["after", "b"]);
  });

  it("days over the daily limit; ignores finished and missed sessions", () => {
    const sessions = [
      session("s1", "a", "2026-12-21", "15:00", "16:00"),
      session("s2", "a", "2026-12-21", "16:10", "17:10"),
      session("s3", "a", "2026-12-21", "17:20", "18:20"),
      session("s4", "a", "2026-12-21", "18:30", "19:00", { status: "missed" }),
    ];
    const c = detectConflicts({ events: [], sessions, preferences: { ...PREFS, maxDailyStudyMinutes: 150 } });
    expect(c).toHaveLength(1);
    expect(c[0]!.message).toEqual({ key: "conflict.dailyLimitExceeded", params: { date: "2026-12-21", minutes: 180, limit: 150 } });
  });

  it("empty input → no conflicts", () => {
    expect(detectConflicts({ events: [], sessions: [], preferences: PREFS })).toEqual([]);
  });
});
