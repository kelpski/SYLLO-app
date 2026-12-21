import { describe, expect, it } from "vitest";
import { computeAvailability, eventBlocksStudy, studyCapacityBetween } from "../src";
import { NOW, PREFS, at, event, fmt } from "./fixtures";

const windows = (d: { windows: { start: Date; end: Date }[] }) => d.windows.map((w) => `${fmt(w.start).slice(11)}-${fmt(w.end).slice(11)}`);

describe("availability", () => {
  it("subtracts events and clips to now", () => {
    const [mon] = computeAvailability({
      from: "2026-12-21",
      to: "2026-12-21",
      preferences: PREFS,
      events: [event("train", "2026-12-21", "17:00", "18:30", { bufferAfterMinutes: 15 })],
      now: at("2026-12-21", "15:32"),
    });
    expect(windows(mon!)).toEqual(["15:35-17:00", "18:45-21:00"]);
    expect(mon!.blockingEventIds).toEqual(["train"]);
    expect(mon!.freeMinutes).toBe(85 + 135);
  });

  it("respects latest finish and sleep", () => {
    const [d] = computeAvailability({
      from: "2026-12-22",
      to: "2026-12-22",
      preferences: { ...PREFS, studyWindows: [{ weekday: 2, start: "06:00", end: "23:30" }], latestFinish: "22:00", sleep: { bedtime: "22:30", wakeTime: "07:00" } },
      events: [],
    });
    expect(windows(d!)).toEqual(["07:00-22:00"]);
  });

  it("free days, free weekdays and weekend-off produce no windows", () => {
    const days = computeAvailability({
      from: "2026-12-24",
      to: "2026-12-27",
      preferences: { ...PREFS, freeDays: ["2026-12-24"], freeWeekdays: [5], weekendAvailable: false },
      events: [],
      now: NOW,
    });
    expect(days.map((d) => d.status)).toEqual(["free_day", "free_day", "weekend_off", "weekend_off"]);
    expect(days[0]!.reason).toEqual({ key: "availability.reason.freeDay", params: {} });
  });

  it("date overrides replace rules, past days are marked", () => {
    const days = computeAvailability({
      from: "2026-12-20",
      to: "2026-12-22",
      preferences: { ...PREFS, dateOverrides: [{ date: "2026-12-22", windows: [{ start: "12:00", end: "13:00" }] }] },
      events: [],
      now: NOW,
    });
    expect(days[0]!.status).toBe("past");
    expect(windows(days[2]!)).toEqual(["12:00-13:00"]);
  });

  it("all-day events and deadline markers don't block; protected time always does", () => {
    expect(eventBlocksStudy({ id: "a", type: "custom", start: NOW, end: NOW, allDay: true })).toBe(false);
    expect(eventBlocksStudy({ id: "d", type: "deadline", start: NOW, end: NOW })).toBe(false);
    expect(eventBlocksStudy({ id: "p", type: "custom", start: NOW, end: NOW, allDay: true, isProtected: true })).toBe(true);
    expect(eventBlocksStudy({ id: "l", type: "school_lesson", start: NOW, end: NOW })).toBe(true);
  });

  it("defaults when no study windows are configured", () => {
    const days = computeAvailability({ from: "2026-12-25", to: "2026-12-26", preferences: { timezone: PREFS.timezone, studyWindows: [] }, events: [] });
    expect(windows(days[0]!)).toEqual(["15:00-21:00"]);
    expect(windows(days[1]!)).toEqual(["10:00-20:00"]);
  });

  it("handles DST days (windows keep wall-clock times)", () => {
    const [d] = computeAvailability({ from: "2026-03-29", to: "2026-03-29", preferences: PREFS, events: [] });
    expect(windows(d!)).toEqual(["10:00-18:00"]);
    expect(d!.freeMinutes).toBe(480);
  });

  it("capacity applies daily caps", () => {
    const days = computeAvailability({ from: "2026-12-21", to: "2026-12-22", preferences: PREFS, events: [], now: NOW });
    expect(studyCapacityBetween(days, NOW, at("2026-12-23", "00:00"))).toBe(360);
    expect(studyCapacityBetween(days, NOW, at("2026-12-21", "16:00"))).toBe(60);
    expect(studyCapacityBetween(days, NOW, NOW)).toBe(0);
  });
});
