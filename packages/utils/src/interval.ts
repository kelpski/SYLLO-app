/**
 * Half-open instant intervals `[start, end)`. Two intervals that merely touch
 * (`a.end === b.start`) do NOT overlap. All functions are pure and return new objects.
 */

export interface Interval {
  start: Date;
  end: Date;
}

const t = (d: Date): number => d.getTime();

export function interval(start: Date, end: Date): Interval {
  return { start: new Date(t(start)), end: new Date(t(end)) };
}

export function isValidInterval(i: Interval): boolean {
  return Number.isFinite(t(i.start)) && Number.isFinite(t(i.end)) && t(i.end) >= t(i.start);
}

export function isEmptyInterval(i: Interval): boolean {
  return t(i.end) <= t(i.start);
}

export function intervalMinutes(i: Interval): number {
  return Math.max(0, (t(i.end) - t(i.start)) / 60_000);
}

export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return t(a.start) < t(b.end) && t(b.start) < t(a.end);
}

export function containsInstant(i: Interval, instant: Date): boolean {
  return t(instant) >= t(i.start) && t(instant) < t(i.end);
}

/** `true` when `inner` lies entirely within `outer`. */
export function containsInterval(outer: Interval, inner: Interval): boolean {
  return t(inner.start) >= t(outer.start) && t(inner.end) <= t(outer.end);
}

export function intersectInterval(a: Interval, b: Interval): Interval | null {
  const start = Math.max(t(a.start), t(b.start));
  const end = Math.min(t(a.end), t(b.end));
  return end > start ? { start: new Date(start), end: new Date(end) } : null;
}

/** Clamps `i` to `bounds`; `null` if nothing remains. */
export function clampInterval(i: Interval, bounds: Interval): Interval | null {
  return intersectInterval(i, bounds);
}

export function sortIntervals<T extends Interval>(intervals: readonly T[]): T[] {
  return [...intervals].sort((a, b) => t(a.start) - t(b.start) || t(a.end) - t(b.end));
}

/** Merges overlapping and touching intervals; drops empty ones. Result is sorted. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = sortIntervals(intervals.filter((i) => !isEmptyInterval(i)));
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && t(i.start) <= t(last.end)) {
      if (t(i.end) > t(last.end)) last.end = new Date(t(i.end));
    } else {
      out.push({ start: new Date(t(i.start)), end: new Date(t(i.end)) });
    }
  }
  return out;
}

/** `base` minus every interval in `remove`. Result is sorted, merged and non-empty. */
export function subtractIntervals(base: readonly Interval[], remove: readonly Interval[]): Interval[] {
  const holes = mergeIntervals(remove);
  const out: Interval[] = [];
  for (const b of mergeIntervals(base)) {
    let cursor = t(b.start);
    const end = t(b.end);
    for (const h of holes) {
      if (t(h.end) <= cursor) continue;
      if (t(h.start) >= end) break;
      if (t(h.start) > cursor) out.push({ start: new Date(cursor), end: new Date(t(h.start)) });
      cursor = Math.max(cursor, t(h.end));
      if (cursor >= end) break;
    }
    if (cursor < end) out.push({ start: new Date(cursor), end: new Date(end) });
  }
  return out;
}

/** Total minutes covered by the union of `intervals`. */
export function totalMinutes(intervals: readonly Interval[]): number {
  return mergeIntervals(intervals).reduce((sum, i) => sum + intervalMinutes(i), 0);
}

/** Expands an interval by `beforeMinutes` / `afterMinutes` (negative values shrink it). */
export function expandInterval(i: Interval, beforeMinutes: number, afterMinutes = beforeMinutes): Interval {
  return {
    start: new Date(t(i.start) - beforeMinutes * 60_000),
    end: new Date(t(i.end) + afterMinutes * 60_000),
  };
}

/** All pairs of overlapping intervals (by index), sorted by first index. O(n log n + k). */
export function findOverlaps(intervals: readonly Interval[]): Array<[number, number]> {
  const order = intervals
    .map((iv, index) => ({ iv, index }))
    .sort((a, b) => t(a.iv.start) - t(b.iv.start) || a.index - b.index);
  const pairs: Array<[number, number]> = [];
  const active: typeof order = [];
  for (const cur of order) {
    for (let k = active.length - 1; k >= 0; k--) {
      if (t(active[k]!.iv.end) <= t(cur.iv.start)) active.splice(k, 1);
    }
    for (const a of active) {
      if (intervalsOverlap(a.iv, cur.iv) && !isEmptyInterval(cur.iv)) {
        pairs.push(a.index < cur.index ? [a.index, cur.index] : [cur.index, a.index]);
      }
    }
    if (!isEmptyInterval(cur.iv)) active.push(cur);
  }
  return pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}
