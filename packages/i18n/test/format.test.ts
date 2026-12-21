import { describe, expect, it } from "vitest";
import {
  calendarDayDifference,
  formatDate,
  formatDuration,
  formatGrade,
  formatPercent,
  formatRelativeDay,
  formatTime,
  greetingKeyFor,
  hourInZone,
  weekdayName,
} from "../src";

const tz = "Europe/Riga";
// Monday 21 December 2026, 15:05 in Riga (UTC+2)
const date = new Date("2026-12-21T13:05:00Z");

describe("formatDuration", () => {
  it.each([
    [75, "1 h 15 min", "1 st. 15 min"],
    [45, "45 min", "45 min"],
    [120, "2 h", "2 st."],
    [0, "0 min", "0 min"],
    [-5, "0 min", "0 min"],
  ])("%i minutes", (minutes, en, lv) => {
    expect(formatDuration(minutes, "en")).toBe(en);
    expect(formatDuration(minutes, "lv")).toBe(lv);
  });

  it("long style uses plurals", () => {
    expect(formatDuration(75, "en", { style: "long" })).toBe("1 hour 15 minutes");
    expect(formatDuration(75, "lv", { style: "long" })).toBe("1 stunda 15 minūšu");
    expect(formatDuration(122, "lv", { style: "long" })).toBe("2 stundas 2 minūtes");
    expect(formatDuration(21, "lv", { style: "long" })).toBe("21 minūte");
    expect(formatDuration(10, "lv", { style: "long" })).toBe("10 minūšu");
  });
});

describe("formatTime", () => {
  it("defaults to 24-hour clock", () => {
    expect(formatTime(date, "lv", { timeZone: tz })).toBe("15:05");
    expect(formatTime(date, "en", { timeZone: tz })).toBe("15:05");
  });
  it("supports 12-hour clock", () => {
    expect(formatTime(date, "en", { timeZone: tz, hour12: true }).replace(/\u202f/g, " ")).toMatch(/^3:05\s?pm$/i);
  });
  it("respects the time zone", () => {
    expect(formatTime(date, "en", { timeZone: "UTC" })).toBe("13:05");
  });
});

describe("formatDate", () => {
  it("uses Latvian month names", () => {
    expect(formatDate(date, "lv", { timeZone: tz })).toBe("21. decembris");
    expect(formatDate(date, "lv", { timeZone: tz, style: "weekdayDayMonth" })).toBe("pirmdiena, 21. decembris");
    expect(formatDate(date, "lv", { timeZone: tz, style: "numeric" })).toBe("21.12.2026");
  });
  it("uses European English formats", () => {
    expect(formatDate(date, "en", { timeZone: tz })).toBe("21 December");
    expect(formatDate(date, "en", { timeZone: tz, style: "numeric" })).toBe("21/12/2026");
  });
  it("uses the timezone's calendar date", () => {
    const lateUtc = new Date("2026-12-21T22:30:00Z"); // 00:30 on 22 Dec in Riga
    expect(formatDate(lateUtc, "en", { timeZone: tz })).toBe("22 December");
  });
});

describe("formatRelativeDay", () => {
  const now = date;
  const plusDays = (n: number) => new Date(now.getTime() + n * 86_400_000);
  it.each([
    [0, "today", "šodien"],
    [1, "tomorrow", "rīt"],
    [-1, "yesterday", "vakar"],
    [3, "in 3 days", "pēc 3 dienām"],
    [21, "in 21 days", "pēc 21 dienas"],
    [-2, "2 days ago", "pirms 2 dienām"],
  ])("%i days", (n, en, lv) => {
    expect(formatRelativeDay(plusDays(n), "en", { timeZone: tz, now })).toBe(en);
    expect(formatRelativeDay(plusDays(n), "lv", { timeZone: tz, now })).toBe(lv);
  });
  it("capitalises on request", () => {
    expect(formatRelativeDay(plusDays(1), "lv", { timeZone: tz, now, capitalize: true })).toBe("Rīt");
  });
  it("counts calendar days across DST", () => {
    // 28 Mar 2026 → 30 Mar 2026 spans the spring-forward change in Riga.
    expect(calendarDayDifference(new Date("2026-03-30T06:00:00Z"), new Date("2026-03-28T20:00:00Z"), tz)).toBe(2);
  });
});

describe("greetings", () => {
  it.each([
    [6, "dashboard.greeting.morning"],
    [11, "dashboard.greeting.morning"],
    [12, "dashboard.greeting.afternoon"],
    [18, "dashboard.greeting.evening"],
    [23, "dashboard.greeting.night"],
    [3, "dashboard.greeting.night"],
  ])("hour %i → %s", (hour, key) => {
    expect(greetingKeyFor(hour)).toBe(key);
  });
  it("supports nameless variants and timezone hours", () => {
    expect(greetingKeyFor(8, { withName: false })).toBe("dashboard.greeting.noName.morning");
    expect(hourInZone(date, tz)).toBe(15);
  });
});

describe("numbers and grades", () => {
  it("formats percentages", () => {
    expect(formatPercent(0.75, "en")).toBe("75%");
    expect(formatPercent(0.75, "lv").replace(/\s/g, "")).toBe("75%");
  });
  it("formats grades", () => {
    expect(formatGrade(7.5, "lv_10", "lv")).toBe("7,5");
    expect(formatGrade(7.5, "lv_10", "en")).toBe("7.5");
    expect(formatGrade(8, "lv_10", "lv")).toBe("8");
    expect(formatGrade(85, "percentage", "en")).toBe("85%");
    expect(formatGrade("b", "letter_af", "en")).toBe("B");
    expect(formatGrade(true, "pass_fail", "lv")).toBe("Ieskaitīts");
    expect(formatGrade(false, "pass_fail", "en")).toBe("Not passed");
  });
  it("names weekdays", () => {
    expect(weekdayName(1, "lv")).toBe("Pirmdiena");
    expect(weekdayName(7, "en", "short")).toBe("Sun");
  });
});
