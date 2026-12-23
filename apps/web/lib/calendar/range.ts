import { weekBounds } from "@syllo/database";
import { addDays, addMonths, startOfMonth, type IsoDate } from "../time";

export const CALENDAR_VIEWS = ["day", "threeDay", "week", "month", "agenda", "workload"] as const;
export type CalendarViewMode = (typeof CALENDAR_VIEWS)[number];

export function visibleRange(view: CalendarViewMode, anchor: IsoDate, weekStart: number): { from: IsoDate; to: IsoDate; days: IsoDate[] } {
  const list = (from: IsoDate, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
  switch (view) {
    case "day":
      return { from: anchor, to: anchor, days: [anchor] };
    case "threeDay":
      return { from: anchor, to: addDays(anchor, 2), days: list(anchor, 3) };
    case "week": {
      const { start, end } = weekBounds(anchor, weekStart);
      return { from: start, to: end, days: list(start, 7) };
    }
    case "month": {
      const first = startOfMonth(anchor);
      const { start } = weekBounds(first, weekStart);
      return { from: start, to: addDays(start, 41), days: list(start, 42) };
    }
    case "agenda":
      return { from: anchor, to: addDays(anchor, 13), days: list(anchor, 14) };
    case "workload": {
      const { start } = weekBounds(anchor, weekStart);
      return { from: start, to: addDays(start, 13), days: list(start, 14) };
    }
  }
}

export function stepAnchor(view: CalendarViewMode, anchor: IsoDate, direction: 1 | -1): IsoDate {
  switch (view) {
    case "day":
      return addDays(anchor, direction);
    case "threeDay":
      return addDays(anchor, 3 * direction);
    case "week":
      return addDays(anchor, 7 * direction);
    case "month":
      return addMonths(anchor, direction);
    case "agenda":
    case "workload":
      return addDays(anchor, 14 * direction);
  }
}

/** Snap minutes to a step (default 15). */
export function snapMinutes(minutes: number, step = 15): number {
  return Math.round(minutes / step) * step;
}
