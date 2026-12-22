import { describe, expect, it } from "vitest";
import { buildWeeklyRRule, expandOccurrenceDates, parseRRule } from "./rrule";

describe("rrule", () => {
  it("parses and builds weekly rules", () => {
    expect(buildWeeklyRRule([4, 2])).toBe("FREQ=WEEKLY;BYDAY=TU,TH");
    expect(parseRRule("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20270101T000000Z")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      byDay: [1],
      count: null,
      until: "2027-01-01",
    });
    expect(parseRRule("FREQ=YEARLY")).toBeNull();
  });
  it("expands weekly BYDAY within a range", () => {
    // 2026-12-01 is a Tuesday.
    expect(expandOccurrenceDates("FREQ=WEEKLY;BYDAY=TU,TH", "2026-12-01", "2026-12-07", "2026-12-17")).toEqual([
      "2026-12-08",
      "2026-12-10",
      "2026-12-15",
      "2026-12-17",
    ]);
  });
  it("honours interval, count, until and exclusions", () => {
    expect(expandOccurrenceDates("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", "2026-12-01", "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-01",
      "2026-12-15",
      "2026-12-29",
    ]);
    expect(expandOccurrenceDates("FREQ=DAILY;COUNT=3", "2026-12-01", "2026-11-01", "2026-12-31")).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
    expect(
      expandOccurrenceDates("FREQ=DAILY", "2026-12-01", "2026-12-01", "2026-12-05", { untilDate: "2026-12-03", excluded: ["2026-12-02"] }),
    ).toEqual(["2026-12-01", "2026-12-03"]);
  });
  it("expands monthly on the same day", () => {
    expect(expandOccurrenceDates("FREQ=MONTHLY", "2026-10-15", "2026-11-01", "2027-01-31")).toEqual(["2026-11-15", "2026-12-15", "2027-01-15"]);
  });
});
