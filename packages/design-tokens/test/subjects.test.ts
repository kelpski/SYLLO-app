import { describe, expect, it } from "vitest";
import {
  findSubjectPreset,
  normalizeSubjectName,
  SUBJECT_BASE_COLORS,
  SUBJECT_COLOR_KEYS,
  subjectColorFor,
  subjectIconFor,
} from "../src";

describe("subjects", () => {
  it("has at least 12 distinct base colours", () => {
    const values = Object.values(SUBJECT_BASE_COLORS);
    expect(SUBJECT_COLOR_KEYS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(values).size).toBe(values.length);
  });

  it("normalises Latvian names", () => {
    expect(normalizeSubjectName("  Latviešu   valoda ")).toBe("latviesu valoda");
    expect(normalizeSubjectName("Ķīmija")).toBe("kimija");
  });

  it.each([
    ["Matemātika", "mathematics", "Calculator"],
    ["Latviešu valoda", "latvian", "BookA"],
    ["Angļu valoda", "english", "Languages"],
    ["Bioloģija", "biology", "Dna"],
    ["Fizika", "physics", "Atom"],
    ["Ķīmija", "chemistry", "FlaskConical"],
    ["Literatūra", "literature", "BookOpen"],
    ["Ekonomika", "economics", "ChartLine"],
    ["Vēsture", "history", "Landmark"],
    ["Datorika", "computing", "Monitor"],
    ["Sports", "sport", "Dumbbell"],
    ["Mūzika", "music", "EighthNotes"],
    ["Vizuālā māksla", "visual_art", "Palette"],
    ["Ģeogrāfija", "geography", "Earth"],
    ["Krievu valoda", "russian", "Speech"],
    ["Vācu valoda", "german", "Speech"],
    ["Sociālās zinības", "social_studies", "Users"],
    ["Programmēšana", "programming", "CodeXml"],
    ["Matemātika II", "mathematics", "Calculator"],
    ["Mathematics", "mathematics", "Calculator"],
  ])("%s → %s", (name, id, icon) => {
    expect(findSubjectPreset(name)?.id).toBe(id);
    expect(subjectIconFor(name)).toBe(icon);
  });

  it("is deterministic for unknown subjects", () => {
    const a = subjectColorFor("Astronomija");
    expect(subjectColorFor("Astronomija")).toBe(a);
    expect(subjectColorFor("ASTRONOMIJA")).toBe(a);
    expect(SUBJECT_COLOR_KEYS).toContain(a);
    expect(subjectIconFor("Astronomija")).toBe("Book");
  });

  it("spreads unknown subjects across the palette", () => {
    const keys = new Set(Array.from({ length: 60 }, (_, i) => subjectColorFor(`Kurss ${i}`)));
    expect(keys.size).toBeGreaterThan(8);
  });
});
