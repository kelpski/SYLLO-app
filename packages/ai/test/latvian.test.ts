import { describe, expect, it } from "vitest";
import {
  detectSubject,
  detectTaskType,
  extractDateHints,
  extractTextbookReferences,
  extractTimeHint,
  extractTopics,
  fold,
  formatTextbookReferences,
  normaliseSubjectName,
  preParse,
  resolveDateHint,
} from "../src/latvian";

// 2026-12-21 is a Monday.
const TODAY = "2026-12-21";

describe("fold", () => {
  it("strips Latvian diacritics and keeps length", () => {
    const s = "Ķīmijā Latviešu Valodā";
    expect(fold(s)).toBe("kimija latviesu valoda");
    expect(fold(s).length).toBe(s.length);
  });
});

describe("brief examples", () => {
  it("Tomorrow I have a maths test on trigonometry.", () => {
    const r = preParse("Tomorrow I have a maths test on trigonometry.", { today: TODAY });
    expect(r.taskType?.taskType).toBe("test");
    expect(r.subject?.key).toBe("mathematics");
    expect(r.dateHints[0]).toMatchObject({ kind: "tomorrow" });
    expect(r.resolvedDueDate).toBe("2026-12-22");
    expect(r.topics).toContain("trigonometry");
    expect(r.language).toBe("en");
  });

  it("Finish my biology presentation by Friday.", () => {
    const r = preParse("Finish my biology presentation by Friday.", { today: TODAY });
    expect(r.taskType?.taskType).toBe("presentation");
    expect(r.subject?.key).toBe("biology");
    expect(r.dateHints[0]).toMatchObject({ kind: "weekday", weekday: 5, role: "due" });
    expect(r.resolvedDueDate).toBe("2026-12-25");
  });

  it("Piektdien PD latviešu valodā par darbības vārdiem.", () => {
    const r = preParse("Piektdien PD latviešu valodā par darbības vārdiem.", { today: TODAY });
    expect(r.taskType).toMatchObject({ taskType: "test", matched: "PD" });
    expect(r.subject?.key).toBe("latvian");
    expect(r.dateHints[0]).toMatchObject({ kind: "weekday", weekday: 5 });
    expect(r.resolvedDueDate).toBe("2026-12-25");
    expect(r.topics).toEqual(["darbības vārdiem"]);
    expect(r.language).toBe("lv");
  });

  it("Uz pirmdienu jāizpilda 5. un 6. uzdevums 87. lpp.", () => {
    const r = preParse("Uz pirmdienu jāizpilda 5. un 6. uzdevums 87. lpp.", { today: TODAY });
    expect(r.taskType?.taskType).toBe("homework");
    expect(r.dateHints[0]).toMatchObject({ kind: "weekday", weekday: 1, role: "due" });
    // today is Monday → "uz pirmdienu" means next Monday
    expect(r.resolvedDueDate).toBe("2026-12-28");
    expect(r.textbookReferences).toEqual([
      { kind: "exercise", numbers: [5, 6], raw: "5. un 6. uzdevums" },
      { kind: "page", numbers: [87], raw: "87. lpp." },
    ]);
    expect(formatTextbookReferences(r.textbookReferences, "lv")).toBe("5. un 6. uzdevums, 87. lpp.");
  });
});

describe("task type lexicon", () => {
  const cases: Array<[string, string]> = [
    ["PD matemātikā", "test"],
    ["pārbaudes darbs fizikā", "test"],
    ["FD bioloģijā", "formative_assessment"],
    ["formatīvais darbs", "formative_assessment"],
    ["ZPD nodošana", "research_project"],
    ["MD angļu valodā", "homework"],
    ["mājasdarbs ķīmijā", "homework"],
    ["ieskaite vēsturē", "summative_assessment"],
    ["eksāmens matemātikā", "exam"],
    ["centralizētais eksāmens", "exam"],
    ["prezentācija ekonomikā", "presentation"],
    ["projekta darbs", "research_project"],
    ["grupu projekts datorikā", "group_project"],
    ["laboratorijas darbs ķīmijā", "practical_work"],
    ["mājas lasīšana literatūrā", "reading"],
    ["atkārtošana pirms ieskaites", "revision"],
    ["study for the physics test", "revision"],
    ["atkārtot trigonometriju", "revision"],
    ["essay for English", "assignment"],
    ["group project in economics", "group_project"],
    ["chemistry lab report", "practical_work"],
    ["revise for history", "revision"],
    ["final exam", "exam"],
  ];
  it.each(cases)("%s → %s", (text, expected) => {
    expect(detectTaskType(text)?.taskType).toBe(expected);
  });

  it("does not treat lowercase 'ce' fragments as exams", () => {
    expect(detectTaskType("ce")?.taskType).not.toBe("exam");
    expect(detectTaskType("CE matemātikā")?.taskType).toBe("exam");
  });

  it("returns null when nothing matches", () => {
    expect(detectTaskType("Labdien!")).toBeNull();
  });
});

describe("subjects", () => {
  const cases: Array<[string, string]> = [
    ["mat.", "mathematics"],
    ["matem.", "mathematics"],
    ["latv. val.", "latvian"],
    ["angļu v.", "english"],
    ["bio.", "biology"],
    ["fiz.", "physics"],
    ["ķīm.", "chemistry"],
    ["kim.", "chemistry"],
    ["lit.", "literature"],
    ["ekon.", "economics"],
    ["vēst.", "history"],
    ["dator.", "computer_science"],
    ["Matemātika", "mathematics"],
    ["Latviešu valoda", "latvian"],
    ["Angļu valoda", "english"],
    ["Bioloģija", "biology"],
    ["Fizika", "physics"],
    ["Ķīmija", "chemistry"],
    ["Literatūra", "literature"],
    ["Ekonomika", "economics"],
    ["Vēsture", "history"],
    ["Datorika", "computer_science"],
    ["matematika", "mathematics"],
  ];
  it.each(cases)("normalises %s → %s", (name, key) => {
    expect(normaliseSubjectName(name)).toBe(key);
  });

  it("prefers the student's own subject list", () => {
    const known = [
      { id: "s-math", name: "Matemātika" },
      { id: "s-lv", name: "Latviešu valoda" },
    ];
    expect(detectSubject("kontroldarbs matemātikā", known)).toMatchObject({ subjectId: "s-math", name: "Matemātika" });
    expect(detectSubject("PD latv. val.", known)).toMatchObject({ subjectId: "s-lv" });
    expect(detectSubject("test in maths", known)).toMatchObject({ subjectId: "s-math", key: "mathematics" });
  });

  it("supports user aliases", () => {
    const known = [{ id: "s1", name: "Matemātika", aliases: ["matene"] }];
    expect(detectSubject("matenē rīt tests", known)?.subjectId).toBe("s1");
  });

  it("does not match subject abbreviations inside other words", () => {
    expect(detectSubject("biography")?.key).not.toBe("biology");
    expect(detectSubject("material")).toBeNull();
  });
});

describe("textbook references", () => {
  it("parses ranges with en dash and vingr.", () => {
    expect(extractTextbookReferences("5.-7. vingr.")).toEqual([{ kind: "exercise", numbers: [5, 6, 7], raw: "5.-7. vingr." }]);
    expect(extractTextbookReferences("5.–7. vingrinājums")[0]?.numbers).toEqual([5, 6, 7]);
  });
  it("parses lists", () => {
    expect(extractTextbookReferences("3., 4. un 8. uzd. 112. lpp.")).toEqual([
      { kind: "exercise", numbers: [3, 4, 8], raw: "3., 4. un 8. uzd." },
      { kind: "page", numbers: [112], raw: "112. lpp." },
    ]);
  });
  it("parses English references", () => {
    const refs = extractTextbookReferences("Do exercises 5 and 6 on page 87, pp. 90-92");
    expect(refs.map((r) => [r.kind, r.numbers])).toEqual([
      ["exercise", [5, 6]],
      ["page", [87]],
      ["page", [90, 91, 92]],
    ]);
    expect(formatTextbookReferences(refs.slice(0, 2), "en")).toBe("exercises 5 and 6, page 87");
  });
  it("parses keyword-first Latvian references and page ranges", () => {
    expect(extractTextbookReferences("lpp. 45")[0]).toMatchObject({ kind: "page", numbers: [45] });
    expect(extractTextbookReferences("87.–89. lpp.")[0]?.numbers).toEqual([87, 88, 89]);
  });
});

describe("date and time hints", () => {
  it("weekday cases", () => {
    expect(extractDateHints("līdz piektdienai")[0]).toMatchObject({ kind: "weekday", weekday: 5, role: "due" });
    // Inflected "tomorrow" forms: līdz rītdienai (by tomorrow), uz rītdienu (for tomorrow).
    expect(extractDateHints("līdz rītdienai")[0]).toMatchObject({ kind: "tomorrow", role: "due" });
    expect(extractDateHints("uz rītdienu")[0]).toMatchObject({ kind: "tomorrow" });
    expect(extractDateHints("līdz parītdienai")[0]).toMatchObject({ kind: "day_after_tomorrow" });
    // "rīts" (morning) must still not be read as tomorrow.
    expect(extractDateHints("labs rīts")).toHaveLength(0);
    expect(extractDateHints("nākamajā otrdienā")[0]).toMatchObject({ kind: "weekday", weekday: 2, next: true });
    expect(extractDateHints("next Monday")[0]).toMatchObject({ kind: "weekday", weekday: 1, next: true });
  });

  it("resolves weekday semantics", () => {
    // Monday 2026-12-21
    expect(resolveDateHint({ kind: "weekday", weekday: 1, next: false, raw: "", role: "due" }, TODAY)).toBe("2026-12-28");
    expect(resolveDateHint({ kind: "weekday", weekday: 1, next: false, raw: "", role: "on" }, TODAY)).toBe("2026-12-21");
    expect(resolveDateHint({ kind: "weekday", weekday: 3, next: false, raw: "", role: "unknown" }, TODAY)).toBe("2026-12-23");
    expect(resolveDateHint({ kind: "weekday", weekday: 3, next: true, raw: "", role: "unknown" }, TODAY)).toBe("2026-12-30");
  });

  it("parses absolute dates and rolls the year", () => {
    const [h] = extractDateHints("Termiņš 12.01.");
    expect(h).toMatchObject({ kind: "absolute", day: 12, month: 1, year: null, role: "due" });
    expect(resolveDateHint(h!, TODAY)).toBe("2027-01-12");
    expect(resolveDateHint(extractDateHints("15. janvārī")[0]!, TODAY)).toBe("2027-01-15");
    expect(resolveDateHint(extractDateHints("2027-02-03")[0]!, TODAY)).toBe("2027-02-03");
    expect(resolveDateHint({ kind: "absolute", day: 31, month: 2, year: 2027, raw: "", role: "unknown" }, TODAY)).toBeNull();
  });

  it("does not read 'rīts' (morning) as tomorrow", () => {
    expect(extractDateHints("labs rīts").length).toBe(0);
    expect(extractDateHints("rīt")[0]?.kind).toBe("tomorrow");
    expect(extractDateHints("parīt")[0]?.kind).toBe("day_after_tomorrow");
  });

  it("handles relative day counts", () => {
    expect(resolveDateHint(extractDateHints("in 3 days")[0]!, TODAY)).toBe("2026-12-24");
    expect(resolveDateHint(extractDateHints("pēc divām nedēļām")[0]!, TODAY)).toBe("2027-01-04");
  });

  it("time hints", () => {
    expect(extractTimeHint("plkst. 14:30")).toMatchObject({ time: "14:30" });
    expect(extractTimeHint("3. stundā")).toMatchObject({ lessonNumber: 3 });
    expect(extractTimeHint("at 3pm")).toMatchObject({ time: "15:00" });
    expect(extractTimeHint("87. lpp.")).toBeNull();
  });
});

describe("topics", () => {
  it("cuts trailing date words", () => {
    expect(extractTopics("test on trigonometry tomorrow")).toEqual(["trigonometry"]);
    expect(extractTopics("presentation on Friday")).toEqual([]);
  });
});
