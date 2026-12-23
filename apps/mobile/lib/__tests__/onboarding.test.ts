import { parseRRule } from "@syllo/utils";
import { describe, expect, it } from "vitest";

import { buildWeeklyRRule, defaultSubjectAppearance, resumeStep } from "../onboarding";

describe("onboarding helpers", () => {
  it("builds weekly RRULEs the shared parser accepts", () => {
    const rule = buildWeeklyRRule([3, 1, 1]);
    expect(rule).toBe("FREQ=WEEKLY;BYDAY=MO,WE");
    expect(parseRRule(rule).byDay?.map((d) => d.weekday)).toEqual([1, 3]);
  });
  it("gives Latvian subjects their preset colour and icon", () => {
    expect(defaultSubjectAppearance("Matemātika")).toEqual({ color: "#6366F1", icon: "Calculator" });
    expect(defaultSubjectAppearance("Unknown subject").color).toMatch(/^#[0-9A-F]{6}$/i);
  });
  it("resumes at the saved step", () => {
    expect(resumeStep(3)).toBe(3);
    expect(resumeStep(99)).toBe(7);
    expect(resumeStep(null)).toBe(0);
  });
});
