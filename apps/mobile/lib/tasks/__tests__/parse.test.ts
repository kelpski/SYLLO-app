import { describe, expect, it } from "vitest";

import { parseLocally } from "../parse";

const subjects = [
  { id: "m", name: "Matemātika", short_name: "Mat." },
  { id: "b", name: "Bioloģija" },
  { id: "l", name: "Latviešu valoda" },
];
const ctx = { now: new Date("2026-12-21T10:00:00Z"), timeZone: "Europe/Riga", subjects };

describe("on-device quick-add parsing", () => {
  it("reads subject, test type and a Latvian relative date", () => {
    const d = parseLocally("Kontroldarbs matemātikā rīt", ctx);
    expect(d).toMatchObject({ subjectId: "m", taskType: "test", dueDate: "2026-12-22", origin: "device" });
    expect(d.title.toLowerCase()).toContain("kontroldarbs");
  });

  it("reads English weekdays and durations and strips them from the title", () => {
    const d = parseLocally("Biology essay for Thursday 1h 30min", ctx);
    expect(d.dueDate).toBe("2026-12-24");
    expect(d.estimatedMinutes).toBe(90);
    expect(d.subjectId).toBeNull(); // "Biology" ≠ "Bioloģija" — no guessing across languages
    expect(d.title).toBe("Biology essay");
  });

  it("falls back to homework with no date", () => {
    expect(parseLocally("Uzrakstīt vēstuli", ctx)).toMatchObject({ taskType: "homework", dueDate: null, title: "Uzrakstīt vēstuli" });
  });
});
