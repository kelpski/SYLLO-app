import { describe, expect, it } from "vitest";
import { defaultSchoolYear, isValidTimeZone, timeZones } from "./options";

describe("options", () => {
  it("computes the school year", () => {
    expect(defaultSchoolYear("2026-12-22")).toEqual({ name: "2026./2027.", starts_on: "2026-09-01", ends_on: "2027-05-31" });
    expect(defaultSchoolYear("2027-03-01").starts_on).toBe("2026-09-01");
  });
  it("lists and validates time zones", () => {
    expect(timeZones()).toContain("Europe/Riga");
    expect(isValidTimeZone("Europe/Riga")).toBe(true);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
  });
});
