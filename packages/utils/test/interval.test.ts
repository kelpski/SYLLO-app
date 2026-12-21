import { describe, expect, it } from "vitest";
import {
  clampInterval,
  createPrng,
  expandInterval,
  findOverlaps,
  intervalMinutes,
  intervalsOverlap,
  mergeIntervals,
  randomInt,
  subtractIntervals,
  totalMinutes,
  type Interval,
} from "../src";

const at = (hhmm: string): Date => new Date(`2026-12-21T${hhmm}:00Z`);
const iv = (a: string, b: string): Interval => ({ start: at(a), end: at(b) });
const fmt = (list: Interval[]): string[] =>
  list.map((i) => `${i.start.toISOString().slice(11, 16)}-${i.end.toISOString().slice(11, 16)}`);

describe("intervals", () => {
  it("treats touching intervals as non-overlapping", () => {
    expect(intervalsOverlap(iv("10:00", "11:00"), iv("11:00", "12:00"))).toBe(false);
    expect(intervalsOverlap(iv("10:00", "11:01"), iv("11:00", "12:00"))).toBe(true);
  });

  it("merges overlapping and touching intervals", () => {
    expect(fmt(mergeIntervals([iv("12:00", "13:00"), iv("10:00", "11:00"), iv("11:00", "11:30"), iv("10:30", "10:45")]))).toEqual([
      "10:00-11:30",
      "12:00-13:00",
    ]);
    expect(mergeIntervals([])).toEqual([]);
  });

  it("subtracts intervals", () => {
    const base = [iv("08:00", "12:00"), iv("13:00", "18:00")];
    const busy = [iv("09:00", "10:00"), iv("11:30", "13:30"), iv("17:00", "19:00")];
    expect(fmt(subtractIntervals(base, busy))).toEqual(["08:00-09:00", "10:00-11:30", "13:30-17:00"]);
    expect(fmt(subtractIntervals(base, []))).toEqual(["08:00-12:00", "13:00-18:00"]);
    expect(subtractIntervals(base, [iv("00:00", "23:00")])).toEqual([]);
  });

  it("clamps and measures", () => {
    expect(clampInterval(iv("08:00", "12:00"), iv("10:00", "20:00"))).toEqual(iv("10:00", "12:00"));
    expect(clampInterval(iv("08:00", "09:00"), iv("10:00", "20:00"))).toBeNull();
    expect(intervalMinutes(iv("08:00", "09:30"))).toBe(90);
    expect(totalMinutes([iv("08:00", "09:00"), iv("08:30", "10:00")])).toBe(120);
    expect(expandInterval(iv("10:00", "11:00"), 15)).toEqual(iv("09:45", "11:15"));
  });

  it("finds overlapping pairs", () => {
    expect(findOverlaps([iv("10:00", "11:00"), iv("10:30", "12:00"), iv("12:00", "13:00"), iv("09:00", "10:45")])).toEqual([
      [0, 1],
      [0, 3],
      [1, 3],
    ]);
  });

  it("property: subtraction result never overlaps removed intervals and stays inside base", () => {
    const rand = createPrng(42);
    for (let round = 0; round < 200; round++) {
      const mk = (): Interval => {
        const s = randomInt(rand, 0, 1400);
        const len = randomInt(rand, 1, 300);
        return { start: new Date(s * 60_000), end: new Date((s + len) * 60_000) };
      };
      const base = Array.from({ length: randomInt(rand, 0, 5) }, mk);
      const remove = Array.from({ length: randomInt(rand, 0, 8) }, mk);
      const result = subtractIntervals(base, remove);
      for (const r of result) {
        expect(r.end.getTime()).toBeGreaterThan(r.start.getTime());
        expect(remove.some((x) => intervalsOverlap(x, r))).toBe(false);
        expect(mergeIntervals(base).some((b) => b.start <= r.start && b.end >= r.end)).toBe(true);
      }
      expect(totalMinutes(result) + totalMinutes(mergeIntervals(base).flatMap((b) => remove.map((x) => clampInterval(x, b)).filter((x): x is Interval => !!x)))).toBeCloseTo(
        totalMinutes(base),
        6,
      );
    }
  });
});
