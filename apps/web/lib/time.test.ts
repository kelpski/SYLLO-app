import { describe, expect, it } from "vitest";
import { localTime, minutesIntoDay, zonedTimeToInstant } from "./time";

describe("time", () => {
  it("converts Riga wall-clock time to instants across DST", () => {
    expect(zonedTimeToInstant("2026-12-22", "08:30", "Europe/Riga").toISOString()).toBe("2026-12-22T06:30:00.000Z");
    expect(zonedTimeToInstant("2026-07-01", "08:30", "Europe/Riga").toISOString()).toBe("2026-07-01T05:30:00.000Z");
    // Day after DST starts (29 March 2026).
    expect(zonedTimeToInstant("2026-03-29", "12:00", "Europe/Riga").toISOString()).toBe("2026-03-29T09:00:00.000Z");
  });
  it("reads local time", () => {
    const i = new Date("2026-12-22T16:05:00Z");
    expect(localTime(i, "Europe/Riga")).toBe("18:05");
    expect(minutesIntoDay(i, "Europe/Riga")).toBe(18 * 60 + 5);
  });
});
