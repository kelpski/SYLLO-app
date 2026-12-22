import { describe, expect, it } from "vitest";
import { snapMinutes, stepAnchor, visibleRange } from "./range";

describe("calendar range", () => {
  it("computes week and month grids from the week start", () => {
    expect(visibleRange("week", "2026-12-23", 1)).toMatchObject({ from: "2026-12-21", to: "2026-12-27" });
    expect(visibleRange("week", "2026-12-23", 7)).toMatchObject({ from: "2026-12-20", to: "2026-12-26" });
    const month = visibleRange("month", "2026-12-15", 1);
    expect(month.from).toBe("2026-11-30");
    expect(month.days).toHaveLength(42);
  });
  it("steps the anchor by view", () => {
    expect(stepAnchor("threeDay", "2026-12-22", 1)).toBe("2026-12-25");
    expect(stepAnchor("month", "2026-12-22", -1)).toBe("2026-11-01");
  });
  it("snaps to 15 minutes", () => {
    expect(snapMinutes(52)).toBe(45);
    expect(snapMinutes(53)).toBe(60);
  });
});
