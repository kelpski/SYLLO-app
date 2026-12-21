/**
 * Availability: free study windows per local day.
 *
 * For each local date:
 * 1. Date override → its windows; else free day / free weekday / weekend-off → none;
 *    else the weekday's study-hour rules (defaults: Mon–Fri 15:00–21:00, Sat–Sun 10:00–20:00).
 * 2. Clamp to `latestFinish`.
 * 3. Subtract sleep (bedtime → wake time, every night).
 * 4. Subtract blocking events (lessons, training, travel, appointments, work, protected time,
 *    external events …) expanded by their buffers and `eventBufferMinutes`. All-day events and
 *    `deadline` markers do not block unless `blocksStudy: true`; protected events always block.
 * 5. Subtract extra busy intervals (e.g. fixed study sessions), clip to `now` (rounded up to
 *    the slot grid), and drop windows shorter than the minimum session length.
 */
import {
  type Interval,
  type LocalDate,
  type LocalTime,
  addDaysLocal,
  ceilToMinutes,
  clampInterval,
  eachDayLocal,
  expandInterval,
  intervalMinutes,
  intervalsOverlap,
  isWeekend,
  localDateTimeToInstant,
  localTimeToMinutes,
  subtractIntervals,
  todayIn,
  weekdayOf,
} from "@syllo/utils";
import {
  type AvailabilityRule,
  type EngineEvent,
  type Message,
  type ResolvedPreferences,
  type StudyPreferences,
  msg,
  resolvePreferences,
} from "./types";

export const DEFAULT_WEEKDAY_WINDOW = { start: "15:00", end: "21:00" } as const;
export const DEFAULT_WEEKEND_WINDOW = { start: "10:00", end: "20:00" } as const;

export type DayStatus = "available" | "free_day" | "weekend_off" | "no_windows" | "past";

export interface DayAvailability {
  date: LocalDate;
  weekday: number;
  /** Free study windows (sorted, non-overlapping). */
  windows: Interval[];
  /** Study-hour windows before events/sleep were removed. */
  baseWindows: Interval[];
  freeMinutes: number;
  /** Max study minutes allowed that day. */
  capMinutes: number;
  status: DayStatus;
  /** Ids of blocking events overlapping the day's study hours. */
  blockingEventIds: string[];
  reason: Message | null;
}

export interface AvailabilityInput {
  /** First local date (inclusive). */
  from: LocalDate | string;
  /** Last local date (inclusive). */
  to: LocalDate | string;
  preferences: StudyPreferences | ResolvedPreferences;
  events: readonly EngineEvent[];
  /** Extra busy intervals (fixed study sessions etc.). */
  busy?: readonly Interval[];
  /** When given, windows before `now` are removed and past days marked `past`. */
  now?: Date;
}

/** Does an event block study time? See module docs for defaults. */
export function eventBlocksStudy(e: EngineEvent): boolean {
  if (e.isProtected) return true;
  if (e.blocksStudy !== undefined) return e.blocksStudy;
  if (e.type === "deadline") return false;
  if (e.allDay) return false;
  return true;
}

/** The interval an event keeps busy, including its buffers. */
export function eventBusyInterval(e: EngineEvent, extraBufferMinutes = 0): Interval {
  return expandInterval(
    { start: e.start, end: e.end },
    (e.bufferBeforeMinutes ?? 0) + extraBufferMinutes,
    (e.bufferAfterMinutes ?? 0) + extraBufferMinutes,
  );
}

function windowInstants(date: LocalDate, start: LocalTime, end: LocalTime, tz: string): Interval | null {
  const s = localDateTimeToInstant(date, start, tz);
  const endsNextDay = localTimeToMinutes(end) <= localTimeToMinutes(start);
  const e = localDateTimeToInstant(endsNextDay ? addDaysLocal(date, 1) : date, end, tz);
  return e.getTime() > s.getTime() ? { start: s, end: e } : null;
}

/** Sleep interval of the night that starts on the evening of `date`. */
export function nightInterval(date: LocalDate, sleep: { bedtime: LocalTime; wakeTime: LocalTime }, tz: string): Interval {
  const bedAfterMidnight = localTimeToMinutes(sleep.bedtime) < 12 * 60;
  const start = localDateTimeToInstant(bedAfterMidnight ? addDaysLocal(date, 1) : date, sleep.bedtime, tz);
  const end = localDateTimeToInstant(addDaysLocal(date, 1), sleep.wakeTime, tz);
  return { start, end: end.getTime() > start.getTime() ? end : start };
}

/** Sleep intervals touching the given local date (previous night, this night). */
export function sleepIntervalsForDate(date: LocalDate, prefs: ResolvedPreferences): Interval[] {
  if (!prefs.sleep) return [];
  return [nightInterval(addDaysLocal(date, -1), prefs.sleep, prefs.timezone), nightInterval(date, prefs.sleep, prefs.timezone)];
}

function rulesForWeekday(prefs: ResolvedPreferences, weekday: number): Array<Pick<AvailabilityRule, "start" | "end">> {
  if (prefs.studyWindows.length === 0) {
    return [weekday >= 6 ? DEFAULT_WEEKEND_WINDOW : DEFAULT_WEEKDAY_WINDOW];
  }
  return prefs.studyWindows.filter((r) => r.weekday === weekday);
}

export function dailyCapMinutes(prefs: ResolvedPreferences, date: LocalDate): number {
  if (isWeekend(date) && prefs.maxDailyStudyMinutesWeekend !== null) return prefs.maxDailyStudyMinutesWeekend;
  return prefs.maxDailyStudyMinutes;
}

function asResolved(p: StudyPreferences | ResolvedPreferences): ResolvedPreferences {
  return resolvePreferences(p as StudyPreferences);
}

export function computeAvailability(input: AvailabilityInput): DayAvailability[] {
  const prefs = asResolved(input.preferences);
  const tz = prefs.timezone;
  const today = input.now ? todayIn(tz, input.now) : null;
  const nowCut = input.now ? ceilToMinutes(input.now, prefs.slotGranularityMinutes) : null;
  const overrides = new Map((prefs.dateOverrides ?? []).map((o) => [o.date, o.windows] as const));
  const freeDays = new Set(prefs.freeDays);
  const blocking = input.events
    .filter(eventBlocksStudy)
    .map((e) => ({ id: e.id, interval: eventBusyInterval(e, prefs.eventBufferMinutes) }));
  const busy = input.busy ?? [];

  return eachDayLocal(input.from, input.to).map((date): DayAvailability => {
    const weekday = weekdayOf(date);
    const capMinutes = dailyCapMinutes(prefs, date);
    const base = (status: DayStatus, reason: Message | null): DayAvailability => ({
      date,
      weekday,
      windows: [],
      baseWindows: [],
      freeMinutes: 0,
      capMinutes,
      status,
      blockingEventIds: [],
      reason,
    });

    if (today && date < today) return base("past", null);

    let rules: Array<{ start: LocalTime; end: LocalTime }>;
    const override = overrides.get(date);
    if (override) {
      rules = override;
    } else if (freeDays.has(date) || prefs.freeWeekdays.includes(weekday)) {
      return base("free_day", msg("availability.reason.freeDay"));
    } else if (weekday >= 6 && !prefs.weekendAvailable) {
      return base("weekend_off", msg("availability.reason.weekendOff"));
    } else {
      rules = rulesForWeekday(prefs, weekday);
    }

    let windows = rules
      .map((r) => windowInstants(date, r.start, r.end, tz))
      .filter((w): w is Interval => w !== null);

    if (prefs.latestFinish) {
      const lf = prefs.latestFinish;
      const lfDate = localTimeToMinutes(lf) < 5 * 60 ? addDaysLocal(date, 1) : date;
      const cap = localDateTimeToInstant(lfDate, lf, tz);
      windows = windows
        .map((w) => clampInterval(w, { start: w.start, end: cap }))
        .filter((w): w is Interval => w !== null);
    }
    const baseWindows = subtractIntervals(windows, sleepIntervalsForDate(date, prefs));

    const blockingEventIds = blocking
      .filter((b) => baseWindows.some((w) => intervalsOverlap(w, b.interval)))
      .map((b) => b.id)
      .sort();
    let free = subtractIntervals(baseWindows, [...blocking.map((b) => b.interval), ...busy]);
    if (nowCut) free = subtractIntervals(free, [{ start: new Date(0), end: nowCut }]);
    free = free.filter((w) => intervalMinutes(w) >= prefs.minSessionMinutes);
    const freeMinutes = free.reduce((s, w) => s + intervalMinutes(w), 0);
    return {
      date,
      weekday,
      windows: free,
      baseWindows,
      freeMinutes,
      capMinutes,
      status: free.length > 0 ? "available" : "no_windows",
      blockingEventIds,
      reason: free.length > 0 ? null : msg("availability.reason.noFreeTime"),
    };
  });
}

/**
 * Study capacity (minutes) in `[from, until)`: per day `min(cap, free window minutes)`.
 * Used by the priority engine to decide whether remaining work still fits before a deadline.
 */
export function studyCapacityBetween(days: readonly DayAvailability[], from: Date, until: Date): number {
  if (until.getTime() <= from.getTime()) return 0;
  const bound: Interval = { start: from, end: until };
  let total = 0;
  for (const d of days) {
    let mins = 0;
    for (const w of d.windows) {
      const c = clampInterval(w, bound);
      if (c) mins += intervalMinutes(c);
    }
    total += Math.min(d.capMinutes, mins);
  }
  return Math.round(total);
}
