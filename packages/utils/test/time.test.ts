import { describe, expect, it } from "vitest";
import {
  addDaysLocal,
  addMonthsLocal,
  asLocalDate,
  ceilToMinutes,
  civilFromDays,
  daysFromCivil,
  deadlineInstant,
  diffDaysLocal,
  eachDayLocal,
  endOfLocalDayInstant,
  getTimezoneOffsetMinutes,
  instantToLocal,
  isLocalDate,
  isLocalTime,
  isValidTimeZone,
  localDateTimeToInstant,
  localDayLengthMinutes,
  localTimeToMinutes,
  minutesBetween,
  minutesToLocalTime,
  resolveLocalDateTime,
  startOfLocalDayInstant,
  startOfWeekLocal,
  todayIn,
  weekdayOf,
} from "../src";

const RIGA = "Europe/Riga";
const NY = "America/New_York";

describe("LocalDate arithmetic", () => {
  it("validates dates", () => {
    expect(isLocalDate("2026-12-21")).toBe(true);
    expect(isLocalDate("2026-02-29")).toBe(false);
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(isLocalDate("2026-13-01")).toBe(false);
    expect(isLocalDate("21.12.2026")).toBe(false);
    expect(() => asLocalDate("nope")).toThrow(RangeError);
  });

  it("round-trips epoch days", () => {
    for (const d of [-800000, -1, 0, 1, 19000, 20443, 2932896]) {
      const { year, month, day } = civilFromDays(d);
      expect(daysFromCivil(year, month, day)).toBe(d);
    }
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
  });

  it("adds and diffs days across month, year and DST boundaries", () => {
    expect(addDaysLocal("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysLocal("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDaysLocal("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDaysLocal("2027-01-01", "2026-12-21")).toBe(11);
    expect(diffDaysLocal("2026-12-21", "2027-01-01")).toBe(-11);
    expect(addMonthsLocal("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsLocal("2026-12-15", 2)).toBe("2027-02-15");
  });

  it("computes ISO weekdays and week starts", () => {
    expect(weekdayOf("2026-12-21")).toBe(1); // Monday
    expect(weekdayOf("2026-12-27")).toBe(7); // Sunday
    expect(weekdayOf("1970-01-01")).toBe(4);
    expect(startOfWeekLocal("2026-12-27", 1)).toBe("2026-12-21");
    expect(startOfWeekLocal("2026-12-27", 7)).toBe("2026-12-27");
    expect(startOfWeekLocal("2026-12-23", 7)).toBe("2026-12-20");
  });

  it("lists days inclusively", () => {
    expect(eachDayLocal("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(eachDayLocal("2026-12-30", "2026-12-29")).toEqual([]);
  });

  it("parses local times", () => {
    expect(isLocalTime("23:59")).toBe(true);
    expect(isLocalTime("24:00")).toBe(true);
    expect(isLocalTime("24:01")).toBe(false);
    expect(localTimeToMinutes("18:30")).toBe(1110);
    expect(minutesToLocalTime(1110)).toBe("18:30");
    expect(minutesToLocalTime(1440)).toBe("24:00");
    expect(minutesToLocalTime(-30)).toBe("23:30");
  });
});

describe("timezones", () => {
  it("knows Riga offsets in winter and summer", () => {
    expect(getTimezoneOffsetMinutes(RIGA, new Date("2026-01-15T12:00:00Z"))).toBe(120);
    expect(getTimezoneOffsetMinutes(RIGA, new Date("2026-07-15T12:00:00Z"))).toBe(180);
    expect(isValidTimeZone(RIGA)).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(() => getTimezoneOffsetMinutes("Mars/Olympus", new Date())).toThrow(RangeError);
  });

  it("converts instants to local time", () => {
    const l = instantToLocal(new Date("2026-12-21T21:30:00Z"), RIGA);
    expect(l.date).toBe("2026-12-21");
    expect(l.time).toBe("23:30");
    expect(l.weekday).toBe(1);
    const l2 = instantToLocal(new Date("2026-12-21T22:30:00Z"), RIGA);
    expect(l2.date).toBe("2026-12-22");
    expect(l2.time).toBe("00:30");
  });

  it("todayIn uses the passed timezone, not the system one", () => {
    const now = new Date("2026-12-21T23:30:00Z");
    expect(todayIn(RIGA, now)).toBe("2026-12-22");
    expect(todayIn(NY, now)).toBe("2026-12-21");
  });

  it("spring-forward gap (last Sunday of March) shifts forward deterministically", () => {
    // 29.03.2026: 03:00 EET → 04:00 EEST in Riga
    const r = resolveLocalDateTime("2026-03-29", "03:30", RIGA);
    expect(r.resolution).toBe("gap");
    expect(r.instant.toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(instantToLocal(r.instant, RIGA).time).toBe("04:30");
    expect(resolveLocalDateTime("2026-03-29", "02:59", RIGA).instant.toISOString()).toBe("2026-03-29T00:59:00.000Z");
    expect(resolveLocalDateTime("2026-03-29", "04:00", RIGA)).toEqual({
      instant: new Date("2026-03-29T01:00:00Z"),
      resolution: "exact",
    });
  });

  it("fall-back overlap (last Sunday of October) takes the earlier instant", () => {
    // 25.10.2026: 04:00 EEST → 03:00 EET in Riga; 03:30 happens twice
    const r = resolveLocalDateTime("2026-10-25", "03:30", RIGA);
    expect(r.resolution).toBe("overlap");
    expect(r.instant.toISOString()).toBe("2026-10-25T00:30:00.000Z");
    expect(resolveLocalDateTime("2026-10-25", "04:00", RIGA).instant.toISOString()).toBe("2026-10-25T02:00:00.000Z");
  });

  it("DST days have 23 and 25 hours", () => {
    expect(localDayLengthMinutes("2026-03-29", RIGA)).toBe(1380);
    expect(localDayLengthMinutes("2026-10-25", RIGA)).toBe(1500);
    expect(localDayLengthMinutes("2026-12-21", RIGA)).toBe(1440);
    expect(minutesBetween(startOfLocalDayInstant("2026-03-29", RIGA), endOfLocalDayInstant("2026-03-29", RIGA))).toBe(
      1380,
    );
  });

  it("supports 24:00 as the end of day", () => {
    expect(localDateTimeToInstant("2026-12-21", "24:00", RIGA).toISOString()).toBe(
      localDateTimeToInstant("2026-12-22", "00:00", RIGA).toISOString(),
    );
  });

  it("works in other zones (New York DST on different dates)", () => {
    // US spring forward 08.03.2026 02:00 → 03:00
    const r = resolveLocalDateTime("2026-03-08", "02:30", NY);
    expect(r.resolution).toBe("gap");
    expect(instantToLocal(r.instant, NY).time).toBe("03:30");
  });

  it("rounds instants", () => {
    expect(ceilToMinutes(new Date("2026-12-21T10:01:00Z"), 5).toISOString()).toBe("2026-12-21T10:05:00.000Z");
    expect(ceilToMinutes(new Date("2026-12-21T10:05:00Z"), 5).toISOString()).toBe("2026-12-21T10:05:00.000Z");
  });
});

describe("deadlineInstant", () => {
  it("date-only deadlines are 23:59 local on that calendar day", () => {
    expect(deadlineInstant("2026-12-22", null, RIGA).toISOString()).toBe("2026-12-22T21:59:00.000Z");
    expect(deadlineInstant("2026-12-22", "08:30", RIGA).toISOString()).toBe("2026-12-22T06:30:00.000Z");
    expect(deadlineInstant("2026-12-22", null, RIGA, "08:00").toISOString()).toBe("2026-12-22T06:00:00.000Z");
  });

  it("date-only deadlines don't shift across DST", () => {
    const before = deadlineInstant("2026-03-28", null, RIGA);
    const after = deadlineInstant("2026-03-29", null, RIGA);
    expect(instantToLocal(before, RIGA)).toMatchObject({ date: "2026-03-28", time: "23:59" });
    expect(instantToLocal(after, RIGA)).toMatchObject({ date: "2026-03-29", time: "23:59" });
    expect(minutesBetween(before, after)).toBe(1380);
  });

  it("travelling Riga → New York: the due DATE stays the same in the new timezone", () => {
    // Student switches profile timezone to New York. The task "due 22.12." remains due on 22.12.
    const rigaDue = deadlineInstant("2026-12-22", null, RIGA);
    const nyDue = deadlineInstant("2026-12-22", null, NY);
    expect(instantToLocal(rigaDue, RIGA).date).toBe("2026-12-22");
    expect(instantToLocal(nyDue, NY).date).toBe("2026-12-22");
    expect(instantToLocal(nyDue, NY).time).toBe("23:59");
    // and "today" flips correctly overnight: 23:30 Riga = 16:30 NY
    const now = new Date("2026-12-21T21:30:00Z");
    expect(todayIn(RIGA, now)).toBe("2026-12-21");
    expect(todayIn(NY, now)).toBe("2026-12-21");
    const later = new Date("2026-12-22T03:00:00Z");
    expect(todayIn(RIGA, later)).toBe("2026-12-22");
    expect(todayIn(NY, later)).toBe("2026-12-21");
  });
});
