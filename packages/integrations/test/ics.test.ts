import { describe, expect, it } from "vitest";
import { exportIcs, foldLine, importIcs, parseContentLine, parseDuration, unescapeText, unfoldLines } from "../src/ics";
import { guessEventType } from "../src/eventType";

const RIGA_VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Riga",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0300",
  "TZNAME:EEST",
  "DTSTART:19700329T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0300",
  "TZOFFSETTO:+0200",
  "TZNAME:EET",
  "DTSTART:19701025T040000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

function cal(...events: string[][]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Google Inc//Google Calendar 70.9054//EN", "X-WR-CALNAME:Treniņi", "X-WR-TIMEZONE:Europe/Riga", ...RIGA_VTIMEZONE, ...events.flat(), "END:VCALENDAR"].join("\r\n");
}

const range = { from: "2026-01-01T00:00:00Z", to: "2028-01-01T00:00:00Z" };
const opts = { range, defaultTimezone: "Europe/Riga" };

describe("lexing", () => {
  it("unfolds lines and unescapes text", () => {
    expect(unfoldLines("SUMMARY:Foot\r\n ball\r\nX:1")).toEqual(["SUMMARY:Football", "X:1"]);
    expect(unescapeText("a\\, b\\; c\\nd\\\\e")).toBe("a, b; c\nd\\e");
  });
  it("parses params with quoted colons", () => {
    expect(parseContentLine('DTSTART;TZID="Europe/Riga";X-A="a:b":20261221T090000')).toEqual({
      name: "DTSTART",
      params: { TZID: "Europe/Riga", "X-A": "a:b" },
      value: "20261221T090000",
    });
  });
  it("parses durations", () => {
    expect(parseDuration("PT1H30M")).toEqual({ days: 0, ms: 5_400_000, negative: false });
    expect(parseDuration("P1W")).toMatchObject({ days: 7 });
  });
});

describe("importIcs", () => {
  it("handles TZID, UTC, floating and all-day values", () => {
    const r = importIcs(
      cal(
        ["BEGIN:VEVENT", "UID:a", "DTSTART;TZID=Europe/Riga:20261221T170000", "DTEND;TZID=Europe/Riga:20261221T183000", "SUMMARY:Futbola treniņš", "LOCATION:Daugavas stadions", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:b", "DTSTART:20261222T080000Z", "DURATION:PT45M", "SUMMARY:Zobārsts", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:c", "DTSTART:20261223T100000", "SUMMARY:Floating", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:d", "DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261227", "SUMMARY:Ziemassvētku brīvlaiks", "END:VEVENT"],
      ),
      opts,
    );
    expect(r.calendarName).toBe("Treniņi");
    const byId = Object.fromEntries(r.events.map((e) => [e.externalId, e]));
    expect(byId.a).toMatchObject({ start: "2026-12-21T15:00:00.000Z", end: "2026-12-21T16:30:00.000Z", timezone: "Europe/Riga", eventType: "sports_training", allDay: false });
    expect(byId.b).toMatchObject({ start: "2026-12-22T08:00:00.000Z", end: "2026-12-22T08:45:00.000Z", timezone: null, eventType: "personal_appointment" });
    expect(byId.c).toMatchObject({ start: "2026-12-23T08:00:00.000Z" }); // floating → Europe/Riga (UTC+2)
    expect(byId.d).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2026-12-27", eventType: "break" });
  });

  it("expands a weekly series across the DST change keeping local wall time", () => {
    const r = importIcs(
      cal([
        "BEGIN:VEVENT",
        "UID:train-1",
        "DTSTART;TZID=Europe/Riga:20270316T180000",
        "DTEND;TZID=Europe/Riga:20270316T193000",
        "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=6",
        "SUMMARY:Basketbola treniņš",
        "END:VEVENT",
      ]),
      opts,
    );
    expect(r.events.map((e) => e.start)).toEqual([
      "2027-03-16T16:00:00.000Z",
      "2027-03-18T16:00:00.000Z",
      "2027-03-23T16:00:00.000Z",
      "2027-03-25T16:00:00.000Z",
      "2027-03-30T15:00:00.000Z", // after DST (28 Mar): 18:00 EEST = 15:00Z
      "2027-04-01T15:00:00.000Z",
    ]);
    expect(r.events[0]!.externalId).toBe("train-1::20270316T160000Z");
    expect(r.events.every((e) => e.isRecurringInstance)).toBe(true);
  });

  it("applies EXDATE, UNTIL and RECURRENCE-ID overrides (moved + cancelled)", () => {
    const r = importIcs(
      cal(
        [
          "BEGIN:VEVENT",
          "UID:swim",
          "DTSTART;TZID=Europe/Riga:20270104T160000",
          "DTEND;TZID=Europe/Riga:20270104T170000",
          "RRULE:FREQ=WEEKLY;UNTIL=20270201T235959Z",
          "EXDATE;TZID=Europe/Riga:20270111T160000",
          "SUMMARY:Peldēšana",
          "END:VEVENT",
        ],
        ["BEGIN:VEVENT", "UID:swim", "RECURRENCE-ID;TZID=Europe/Riga:20270118T160000", "DTSTART;TZID=Europe/Riga:20270119T170000", "DTEND;TZID=Europe/Riga:20270119T180000", "SUMMARY:Peldēšana (pārcelta)", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:swim", "RECURRENCE-ID;TZID=Europe/Riga:20270125T160000", "DTSTART;TZID=Europe/Riga:20270125T160000", "STATUS:CANCELLED", "SUMMARY:Peldēšana", "END:VEVENT"],
      ),
      opts,
    );
    expect(r.events.map((e) => [e.externalId, e.start, e.title])).toEqual([
      ["swim::20270104T140000Z", "2027-01-04T14:00:00.000Z", "Peldēšana"],
      ["swim::20270118T140000Z", "2027-01-19T15:00:00.000Z", "Peldēšana (pārcelta)"],
      ["swim::20270201T140000Z", "2027-02-01T14:00:00.000Z", "Peldēšana"],
    ]);
  });

  it("supports monthly BYDAY ordinals and yearly rules, limited by range", () => {
    const r = importIcs(
      cal(
        ["BEGIN:VEVENT", "UID:m", "DTSTART;TZID=Europe/Riga:20270101T090000", "RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3", "SUMMARY:Pulciņš", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:y", "DTSTART;VALUE=DATE:20260918", "RRULE:FREQ=YEARLY", "SUMMARY:Dzimšanas diena", "END:VEVENT"],
      ),
      { ...opts, range: { from: "2026-12-01T00:00:00Z", to: "2027-12-31T00:00:00Z" } },
    );
    const monthly = r.events.filter((e) => e.uid === "m").map((e) => e.start);
    expect(monthly).toEqual(["2027-01-29T07:00:00.000Z", "2027-02-26T07:00:00.000Z", "2027-03-26T07:00:00.000Z"]);
    const yearly = r.events.filter((e) => e.uid === "y").map((e) => e.startDate);
    expect(yearly).toEqual(["2027-09-18"]);
  });

  it("caps infinite series and warns", () => {
    const r = importIcs(
      cal(["BEGIN:VEVENT", "UID:daily", "DTSTART:20260101T060000Z", "RRULE:FREQ=DAILY", "SUMMARY:Run", "END:VEVENT"]),
      { ...opts, maxInstances: 10 },
    );
    expect(r.events).toHaveLength(10);
    expect(r.warnings.map((w) => w.key)).toContain("integrations.ics.warnings.tooManyInstances");
  });

  it("maps Windows/Outlook and prefixed TZIDs and warns on unknown ones", () => {
    const r = importIcs(
      cal(
        ["BEGIN:VEVENT", "UID:w", 'DTSTART;TZID="FLE Standard Time":20261221T100000', "SUMMARY:Lekcija", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:p", "DTSTART;TZID=/mozilla.org/20050126_1/Europe/Riga:20261221T100000", "SUMMARY:x", "END:VEVENT"],
        ["BEGIN:VEVENT", "UID:u", "DTSTART;TZID=Mars/Olympus:20261221T100000", "SUMMARY:y", "END:VEVENT"],
      ),
      opts,
    );
    expect(r.events.map((e) => e.start)).toEqual(["2026-12-21T08:00:00.000Z", "2026-12-21T08:00:00.000Z", "2026-12-21T08:00:00.000Z"]);
    expect(r.warnings).toContainEqual({ key: "integrations.ics.warnings.unknownTimezone", params: { tzid: "Mars/Olympus" } });
  });

  it("handles a DST gap time (spring forward) by shifting forward", () => {
    const r = importIcs(cal(["BEGIN:VEVENT", "UID:g", "DTSTART;TZID=Europe/Riga:20270328T033000", "SUMMARY:x", "END:VEVENT"]), opts);
    expect(r.events[0]!.start).toBe("2027-03-28T01:30:00.000Z"); // 04:30 EEST
  });

  it("rejects non-calendar input and skips events without DTSTART", () => {
    expect(importIcs("hello", opts).warnings[0]!.key).toBe("integrations.ics.warnings.notCalendar");
    const r = importIcs(cal(["BEGIN:VEVENT", "UID:x", "SUMMARY:no start", "END:VEVENT"]), opts);
    expect(r.stats.skipped).toBe(1);
    expect(r.events).toHaveLength(0);
  });
});

describe("guessEventType", () => {
  it.each([
    ["Futbola treniņš", "sports_training"],
    ["Basketball practice", "sports_training"],
    ["Matemātikas stunda", "school_lesson"],
    ["Ārsts", "personal_appointment"],
    ["Lidojums uz Londonu", "travel"],
    ["Gatavošanās eksāmenam", "test_preparation"],
    ["Ballīte", "custom"],
  ])("%s → %s", (title, type) => {
    expect(guessEventType(title).type).toBe(type);
  });
});

describe("exportIcs", () => {
  it("exports valid, folded, escaped iCalendar that re-imports", () => {
    const long = "Gatavošanās PD matemātikā: trigonometrija, sinusu un kosinusu teorēmas; 87. lpp. un vēl daudz teksta, lai rinda būtu gara";
    const text = exportIcs(
      [
        { id: "ev-1", title: long, description: "Rinda 1\nRinda 2", allDay: false, start: "2026-12-22T15:00:00Z", end: "2026-12-22T16:00:00Z", eventType: "test_preparation" },
        { id: "ev-2", title: "Brīvlaiks", allDay: true, startDate: "2026-12-24", endDate: "2027-01-04" },
        { id: "bad", title: "no time", allDay: false },
      ],
      { calendarName: "Werloo", timezone: "Europe/Riga", now: new Date("2026-12-21T00:00:00Z") },
    );
    for (const line of text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(text).toContain("DESCRIPTION:Rinda 1\\nRinda 2");
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    const back = importIcs(text, opts);
    expect(back.events.map((e) => e.title)).toEqual([long, "Brīvlaiks"]);
    expect(back.events[0]).toMatchObject({ externalId: "ev-1@syllo.app", start: "2026-12-22T15:00:00.000Z", description: "Rinda 1\nRinda 2" });
    expect(back.events[1]).toMatchObject({ startDate: "2026-12-24", endDate: "2027-01-04" });
  });

  it("folds multi-byte characters safely", () => {
    const folded = foldLine("SUMMARY:" + "ā".repeat(60));
    for (const l of folded.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(unfoldLines(folded)[0]).toBe("SUMMARY:" + "ā".repeat(60));
  });
});

describe("wallTimeToInstant", () => {
  it("picks the earlier instant in the autumn overlap", async () => {
    const { wallTimeToInstant } = await import("../src/tz");
    expect(wallTimeToInstant(2026, 10, 25, 3, 30, 0, "Europe/Riga").toISOString()).toBe("2026-10-25T00:30:00.000Z");
  });
});
