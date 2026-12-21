import { describe, expect, it } from "vitest";
import { addDays, daysBetween, isIsoDate, isoWeekday, localIsoDate, weekBounds } from "./dates";

describe("dates", () => {
  it("derives the local date in the student's timezone", () => {
    // 22:30 UTC on 21 Dec is already 22 Dec in Riga (UTC+2) but still 21 Dec in New York.
    const instant = new Date("2026-12-21T22:30:00Z");
    expect(localIsoDate(instant, "Europe/Riga")).toBe("2026-12-22");
    expect(localIsoDate(instant, "America/New_York")).toBe("2026-12-21");
    expect(localIsoDate(instant, "UTC")).toBe("2026-12-21");
  });

  it("handles the DST switch without drifting", () => {
    // EU DST starts 2027-03-28 at 01:00 UTC; Riga goes from UTC+2 to UTC+3.
    expect(localIsoDate(new Date("2027-03-27T21:59:00Z"), "Europe/Riga")).toBe("2027-03-27");
    expect(localIsoDate(new Date("2027-03-27T22:00:00Z"), "Europe/Riga")).toBe("2027-03-28");
    expect(addDays("2027-03-27", 1)).toBe("2027-03-28");
    expect(addDays("2027-03-28", 1)).toBe("2027-03-29");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-21", "2027-01-04")).toBe(14);
  });

  it("validates ISO dates", () => {
    expect(isIsoDate("2026-12-21")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("21.12.2026")).toBe(false);
    expect(() => addDays("2026-13-01", 1)).toThrow(RangeError);
  });

  it("computes ISO weekdays and week bounds", () => {
    expect(isoWeekday("2026-12-21")).toBe(1); // Monday
    expect(isoWeekday("2026-12-27")).toBe(7); // Sunday
    expect(weekBounds("2026-12-24")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekBounds("2026-12-24", 7)).toEqual({ start: "2026-12-20", end: "2026-12-26" });
    expect(() => weekBounds("2026-12-24", 0)).toThrow(RangeError);
  });
});
