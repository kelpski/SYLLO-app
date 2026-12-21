import { describe, expect, it } from "vitest";
import { expandRecurrence, instantToLocal, parseRRule, RecurrenceParseError } from "../src";

const RIGA = "Europe/Riga";
const range = (a: string, b: string): [Date, Date] => [new Date(a), new Date(b)];

describe("parseRRule", () => {
  it("parses supported parts", () => {
    expect(parseRRule("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      byDay: [{ weekday: 1 }, { weekday: 3 }],
      count: 10,
    });
    expect(parseRRule("FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20270630")).toEqual({
      freq: "MONTHLY",
      byDay: [{ weekday: 5, ordinal: -1 }],
      until: "2027-06-30",
    });
    expect(parseRRule("FREQ=DAILY;UNTIL=20261231T215900Z").until).toEqual(new Date("2026-12-31T21:59:00Z"));
  });

  it("rejects unsupported rules", () => {
    expect(() => parseRRule("FREQ=YEARLY")).toThrow(RecurrenceParseError);
    expect(() => parseRRule("BYDAY=MO")).toThrow(RecurrenceParseError);
    expect(() => parseRRule("FREQ=WEEKLY;BYHOUR=5")).toThrow(RecurrenceParseError);
  });
});

describe("expandRecurrence", () => {
  it("weekly 18:00 training stays 18:00 local across the October DST change", () => {
    const occ = expandRecurrence(
      { startDate: "2026-10-06", startTime: "18:00", durationMinutes: 90, rule: "FREQ=WEEKLY;BYDAY=TU,TH" },
      ...range("2026-10-15T00:00:00Z", "2026-11-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-10-15", "2026-10-20", "2026-10-22", "2026-10-27", "2026-10-29"]);
    for (const o of occ) {
      expect(instantToLocal(o.start, RIGA).time).toBe("18:00");
      expect(instantToLocal(o.end, RIGA).time).toBe("19:30");
    }
    // UTC hour changes from 15:00 (EEST) to 16:00 (EET)
    expect(occ[0]!.start.toISOString()).toBe("2026-10-15T15:00:00.000Z");
    expect(occ[3]!.start.toISOString()).toBe("2026-10-27T16:00:00.000Z");
  });

  it("weekly occurrence across the March DST change", () => {
    const occ = expandRecurrence(
      { startDate: "2026-03-22", startTime: "10:00", durationMinutes: 60, rule: { freq: "WEEKLY" } },
      ...range("2026-03-20T00:00:00Z", "2026-04-06T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.start.toISOString())).toEqual([
      "2026-03-22T08:00:00.000Z",
      "2026-03-29T07:00:00.000Z",
      "2026-04-05T07:00:00.000Z",
    ]);
  });

  it("an occurrence inside the DST gap is shifted forward", () => {
    const occ = expandRecurrence(
      { startDate: "2026-03-28", startTime: "03:30", durationMinutes: 30, rule: "FREQ=DAILY;COUNT=2" },
      ...range("2026-03-01T00:00:00Z", "2026-04-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => instantToLocal(o.start, RIGA).time)).toEqual(["03:30", "04:30"]);
  });

  it("supports INTERVAL, COUNT and EXDATE (COUNT counts before EXDATE)", () => {
    const occ = expandRecurrence(
      {
        startDate: "2026-12-01",
        startTime: "16:00",
        durationMinutes: 45,
        rule: "FREQ=DAILY;INTERVAL=2;COUNT=5",
        exdates: ["2026-12-05"],
      },
      ...range("2026-11-01T00:00:00Z", "2027-02-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-12-01", "2026-12-03", "2026-12-07", "2026-12-09"]);
    expect(occ.map((o) => o.index)).toEqual([0, 1, 3, 4]);
  });

  it("supports UNTIL (inclusive local date)", () => {
    const occ = expandRecurrence(
      { startDate: "2026-12-21", startTime: "17:00", durationMinutes: 60, rule: "FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20261228" },
      ...range("2026-12-01T00:00:00Z", "2027-02-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-12-21", "2026-12-25", "2026-12-28"]);
  });

  it("monthly by month day skips months without that day", () => {
    const occ = expandRecurrence(
      { startDate: "2027-01-31", startTime: "12:00", durationMinutes: 60, rule: "FREQ=MONTHLY;COUNT=4" },
      ...range("2027-01-01T00:00:00Z", "2028-01-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31"]);
  });

  it("monthly by ordinal weekday (last Friday)", () => {
    const occ = expandRecurrence(
      { startDate: "2026-12-25", startTime: "12:00", durationMinutes: 60, rule: "FREQ=MONTHLY;BYDAY=-1FR;COUNT=3" },
      ...range("2026-12-01T00:00:00Z", "2028-01-01T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-12-25", "2027-01-29", "2027-02-26"]);
  });

  it("biweekly with BYDAY", () => {
    const occ = expandRecurrence(
      { startDate: "2026-12-21", startTime: "15:00", durationMinutes: 60, rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE" },
      ...range("2026-12-21T00:00:00Z", "2027-01-20T00:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-12-21", "2026-12-23", "2027-01-04", "2027-01-06", "2027-01-18"]);
  });

  it("includes occurrences that started before the range but overlap it", () => {
    const occ = expandRecurrence(
      { startDate: "2026-12-21", startTime: "18:00", durationMinutes: 120, rule: "FREQ=DAILY" },
      ...range("2026-12-22T17:00:00Z", "2026-12-22T18:00:00Z"),
      RIGA,
    );
    expect(occ.map((o) => o.date)).toEqual(["2026-12-22"]);
  });

  it("returns [] for an empty range", () => {
    expect(
      expandRecurrence(
        { startDate: "2026-12-21", startTime: "18:00", durationMinutes: 60, rule: "FREQ=DAILY" },
        ...range("2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"),
        RIGA,
      ),
    ).toEqual([]);
  });
});
