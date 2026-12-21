import { describe, expect, it } from "vitest";
import { parseDurationText, resolveFirstDate, resolveRelativeDate } from "../src";

const RIGA = "Europe/Riga";
// Monday 21 December 2026, 12:00 in Riga
const now = new Date("2026-12-21T10:00:00Z");
const opts = { now, timezone: RIGA, weekStart: 1 };
const first = (text: string, o = opts) => resolveFirstDate(text, o);
const dateOf = (text: string, o = opts) => first(text, o)?.date ?? null;

describe("resolveRelativeDate — Latvian", () => {
  it("today / tomorrow / day after tomorrow", () => {
    expect(dateOf("šodien jāizpilda")).toBe("2026-12-21");
    expect(dateOf("Matemātika rīt")).toBe("2026-12-22");
    expect(dateOf("rītdien kontroldarbs")).toBe("2026-12-22");
    expect(dateOf("Bioloģija parīt")).toBe("2026-12-23");
    expect(dateOf("aizparīt")).toBe("2026-12-24");
    // without diacritics, as typed on some keyboards
    expect(dateOf("sodien")).toBe("2026-12-21");
    expect(dateOf("parit")).toBe("2026-12-23");
  });

  it("does not treat 'rīta' (morning) as tomorrow", () => {
    expect(resolveRelativeDate("no rīta skrējiens", opts)).toEqual([]);
  });

  it("weekday forms (nominative, locative, short, accusative, dative)", () => {
    expect(dateOf("piektdien")).toBe("2026-12-25");
    expect(dateOf("piektdienā")).toBe("2026-12-25");
    expect(dateOf("piektdiena")).toBe("2026-12-25");
    expect(dateOf("līdz piektdienai")).toBe("2026-12-25");
    expect(dateOf("trešdien")).toBe("2026-12-23");
    expect(dateOf("tresdien")).toBe("2026-12-23");
    expect(dateOf("svētdien")).toBe("2026-12-27");
    expect(dateOf("ceturtdien")).toBe("2026-12-24");
    expect(dateOf("sestdien")).toBe("2026-12-26");
    expect(dateOf("otrdien")).toBe("2026-12-22");
  });

  it("bare weekday = next occurrence strictly after today", () => {
    // today is Monday → "pirmdien" means next Monday
    expect(dateOf("pirmdien")).toBe("2026-12-28");
    expect(dateOf("Monday")).toBe("2026-12-28");
  });

  it("'uz pirmdienu' means due Monday and includes the preposition in matchedText", () => {
    const m = first("Angļu valoda uz pirmdienu 5. un 6. uzdevums");
    expect(m?.date).toBe("2026-12-28");
    expect(m?.matchedText).toBe("uz pirmdienu");
    expect(m?.kind).toBe("weekday");
  });

  it("'nākamajā piektdienā' is the Friday of next week", () => {
    expect(dateOf("nākamajā piektdienā")).toBe("2027-01-01");
    expect(dateOf("nākamnedēļ piektdien")).toBe("2027-01-01");
    expect(first("nākamajā piektdienā")?.confidence).toBeLessThan(0.8);
  });

  it("'šajā piektdienā' is this week's Friday", () => {
    expect(dateOf("šajā piektdienā")).toBe("2026-12-25");
    // On Saturday, "this Friday" already passed → next Friday, lower confidence
    const sat = { ...opts, now: new Date("2026-12-26T10:00:00Z") };
    expect(dateOf("šo piektdien", sat)).toBe("2027-01-01");
    expect(first("šo piektdien", sat)?.confidence).toBeLessThan(0.7);
  });

  it("offsets: pēc N dienām / nedēļām", () => {
    expect(dateOf("pēc 3 dienām")).toBe("2026-12-24");
    expect(dateOf("pēc trim dienām")).toBe("2026-12-24");
    expect(dateOf("pēc nedēļas")).toBe("2026-12-28");
    expect(dateOf("pēc divām nedēļām")).toBe("2027-01-04");
    expect(dateOf("5 dienu laikā")).toBe("2026-12-26");
  });

  it("explicit dates", () => {
    expect(dateOf("līdz 21.12.2026")).toBe("2026-12-21");
    expect(dateOf("termiņš 28.12.")).toBe("2026-12-28");
    expect(dateOf("termiņš 05.01")).toBe("2027-01-05");
    expect(dateOf("21. decembrī")).toBe("2026-12-21");
    expect(dateOf("15. janvārī")).toBe("2027-01-15");
    expect(dateOf("2027. gada 3. februārī")).toBe("2027-02-03");
    expect(dateOf("31.02.")).toBeNull();
  });

  it("year inference for dates without a year", () => {
    // 10.12. is 11 days ago (within tolerance) → this year, low confidence
    expect(first("10.12.")).toMatchObject({ date: "2026-12-10", confidence: 0.6 });
    // 01.09. is long past → next year
    expect(first("01.09.")).toMatchObject({ date: "2027-09-01" });
  });

  it("does not mistake '1.5 h' or '5. un 6. uzdevums' for dates", () => {
    expect(resolveRelativeDate("1.5 h darba", opts)).toEqual([]);
    expect(resolveRelativeDate("5. un 6. uzdevums", opts)).toEqual([]);
  });
});

describe("resolveRelativeDate — English", () => {
  it("relative days", () => {
    expect(dateOf("due today")).toBe("2026-12-21");
    expect(dateOf("essay tomorrow")).toBe("2026-12-22");
    expect(dateOf("the day after tomorrow")).toBe("2026-12-23");
  });

  it("weekdays and modifiers", () => {
    expect(dateOf("by Friday")).toBe("2026-12-25");
    expect(first("by Friday")?.matchedText).toBe("by Friday");
    expect(dateOf("next friday")).toBe("2027-01-01");
    expect(dateOf("this Friday")).toBe("2026-12-25");
    expect(dateOf("last friday")).toBe("2026-12-18");
    expect(dateOf("by fri")).toBe("2026-12-25");
    // bare abbreviations are not matched ("sat" is a verb)
    expect(resolveRelativeDate("I sat down", opts)).toEqual([]);
  });

  it("offsets", () => {
    expect(dateOf("in 3 days")).toBe("2026-12-24");
    expect(dateOf("in three days")).toBe("2026-12-24");
    expect(dateOf("in a week")).toBe("2026-12-28");
    expect(dateOf("within 2 weeks")).toBe("2027-01-04");
    expect(dateOf("4 days from now")).toBe("2026-12-25");
  });

  it("explicit dates", () => {
    expect(dateOf("2026-12-21")).toBe("2026-12-21");
    expect(dateOf("December 21")).toBe("2026-12-21");
    expect(dateOf("Dec 28th, 2026")).toBe("2026-12-28");
    expect(dateOf("the 3rd of January")).toBe("2027-01-03");
    expect(dateOf("21/12/2026")).toBe("2026-12-21");
    expect(dateOf("2026-02-30")).toBeNull();
  });

  it("next week", () => {
    expect(first("next week")).toMatchObject({ date: "2026-12-28", kind: "week", confidence: 0.5 });
  });
});

describe("resolveRelativeDate — mixed and context", () => {
  it("returns every date in order with indices", () => {
    const all = resolveRelativeDate("Fizika rīt, Ķīmija piektdien un tests 15. janvārī", opts);
    expect(all.map((m) => m.date)).toEqual(["2026-12-22", "2026-12-25", "2027-01-15"]);
    for (const m of all) {
      expect("Fizika rīt, Ķīmija piektdien un tests 15. janvārī".slice(m.index, m.index + m.matchedText.length)).toBe(
        m.matchedText,
      );
    }
  });

  it("uses the user's timezone to decide 'today'", () => {
    // 23:30 UTC on Monday = Tuesday 01:30 in Riga, Monday 18:30 in New York
    const late = new Date("2026-12-21T23:30:00Z");
    expect(dateOf("rīt", { now: late, timezone: RIGA, weekStart: 1 })).toBe("2026-12-23");
    expect(dateOf("tomorrow", { now: late, timezone: "America/New_York", weekStart: 1 })).toBe("2026-12-22");
  });

  it("respects a Sunday week start for 'next <weekday>'", () => {
    // Week starting Sunday 20.12 → next week starts 27.12 → next Monday 28.12
    expect(dateOf("next monday", { ...opts, weekStart: 7 })).toBe("2026-12-28");
  });

  it("returns [] for text without dates", () => {
    expect(resolveRelativeDate("", opts)).toEqual([]);
    expect(resolveRelativeDate("Izlasīt 3. nodaļu", opts)).toEqual([]);
  });
});

describe("parseDurationText", () => {
  const mins = (t: string) => parseDurationText(t)?.minutes ?? null;
  it("parses minutes and hours", () => {
    expect(mins("45 min")).toBe(45);
    expect(mins("45min")).toBe(45);
    expect(mins("aptuveni 40 minūtes")).toBe(40);
    expect(mins("90 minutes")).toBe(90);
    expect(mins("2 stundas")).toBe(120);
    expect(mins("1 st.")).toBe(60);
    expect(mins("2 hrs")).toBe(120);
  });

  it("parses compound and fractional durations", () => {
    expect(mins("1h 30min")).toBe(90);
    expect(mins("1 h un 15 min")).toBe(75);
    expect(mins("1 hour and 15 minutes")).toBe(75);
    expect(mins("1h 30")).toBe(90);
    expect(mins("1,5 h")).toBe(90);
    expect(mins("1.5h")).toBe(90);
    expect(mins("1:30 h")).toBe(90);
  });

  it("parses word durations", () => {
    expect(mins("pusstunda")).toBe(30);
    expect(mins("pusotra stunda")).toBe(90);
    expect(mins("ceturtdaļstunda")).toBe(15);
    expect(mins("half an hour")).toBe(30);
    expect(mins("an hour")).toBe(60);
    expect(mins("an hour and a half")).toBe(90);
    expect(mins("a quarter of an hour")).toBe(15);
  });

  it("returns null when there is no duration", () => {
    expect(parseDurationText("Matemātika rīt")).toBeNull();
    expect(parseDurationText("18:30")).toBeNull();
    expect(parseDurationText("")).toBeNull();
  });

  it("reports the matched text", () => {
    expect(parseDurationText("Esejai vajag 1h 30min laika")).toMatchObject({ minutes: 90, matchedText: "1h 30min" });
  });
});
