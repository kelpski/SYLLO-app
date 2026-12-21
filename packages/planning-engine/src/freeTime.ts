/**
 * Free-time predictor: "If you start now you could finish by 19:40."
 *
 * Simulates working through today's remaining work starting at `now`, inside today's free
 * study windows (events, sleep and latest-finish respected), in blocks no longer than
 * `breakFrequencyMinutes` separated by `minBreakMinutes` breaks. The daily study cap is NOT
 * applied by default (the student asked "when could I be done?"); pass `respectDailyCap`.
 */
import { type Interval, type LocalTime, addMinutes, ceilToMinutes, instantToLocal, todayIn } from "@syllo/utils";
import { computeAvailability } from "./availability";
import { remainingWorkMinutes } from "./durations";
import { type EngineEvent, type EngineTask, type Message, type StudyPreferences, msg, resolvePreferences } from "./types";

export interface FinishPredictionInput {
  now: Date;
  /** Work for today: tasks (remaining work is computed) and/or explicit minutes. */
  tasks?: readonly EngineTask[];
  extraMinutes?: number;
  events: readonly EngineEvent[];
  preferences: StudyPreferences;
  /** Busy intervals that are not events (e.g. fixed sessions for other things). */
  busy?: readonly Interval[];
  respectDailyCap?: boolean;
}

export interface FinishPrediction {
  totalMinutes: number;
  /** `null` when the work does not fit into today's free time. */
  finishAt: Date | null;
  finishTime: LocalTime | null;
  fitsToday: boolean;
  /** Minutes that do not fit today. */
  overflowMinutes: number;
  /** Free window minutes left today after finishing. */
  freeAfterMinutes: number;
  breaks: number;
  message: Message;
}

export function predictFinishTime(input: FinishPredictionInput): FinishPrediction {
  const prefs = resolvePreferences(input.preferences);
  const tz = prefs.timezone;
  const today = todayIn(tz, input.now);
  const total = Math.round(
    (input.tasks ?? []).reduce((s, t) => s + remainingWorkMinutes(t), 0) + (input.extraMinutes ?? 0),
  );
  // Use small windows too (the student decides), so min session length doesn't hide time.
  const [day] = computeAvailability({
    from: today,
    to: today,
    preferences: { ...prefs, minSessionMinutes: 5 },
    events: input.events,
    busy: input.busy,
    now: input.now,
  });
  const windows = day?.windows ?? [];
  const capLeft = input.respectDailyCap ? (day?.capMinutes ?? Infinity) : Infinity;
  const block = prefs.breakFrequencyMinutes || prefs.maxSessionMinutes;
  const brk = prefs.minBreakMinutes;

  if (total <= 0) {
    const free = windows.reduce((s, w) => s + (w.end.getTime() - w.start.getTime()) / 60_000, 0);
    return {
      totalMinutes: 0,
      finishAt: input.now,
      finishTime: instantToLocal(input.now, tz).time,
      fitsToday: true,
      overflowMinutes: 0,
      freeAfterMinutes: Math.round(free),
      breaks: 0,
      message: msg("freeTime.nothingLeft", { freeMinutes: Math.round(free) }),
    };
  }

  let left = Math.min(total, capLeft);
  let cursor = ceilToMinutes(input.now, 1);
  let breaks = 0;
  let continuous = 0;
  let finish: Date | null = null;
  for (const w of windows) {
    if (left <= 0) break;
    if (cursor.getTime() < w.start.getTime()) {
      cursor = w.start;
      continuous = 0; // a gap counts as a break
    }
    while (left > 0 && cursor.getTime() < w.end.getTime()) {
      if (continuous >= block) {
        cursor = addMinutes(cursor, brk);
        continuous = 0;
        breaks++;
        if (cursor.getTime() >= w.end.getTime()) break;
      }
      const room = (w.end.getTime() - cursor.getTime()) / 60_000;
      const step = Math.min(left, block - continuous, room);
      cursor = addMinutes(cursor, step);
      left -= step;
      continuous += step;
      if (left <= 0) finish = cursor;
    }
  }
  const overflow = Math.round(left + Math.max(0, total - capLeft));
  const freeAfter = finish
    ? windows.reduce((s, w) => {
        const start = Math.max(w.start.getTime(), finish!.getTime());
        return s + Math.max(0, (w.end.getTime() - start) / 60_000);
      }, 0)
    : 0;
  if (finish && overflow === 0) {
    const time = instantToLocal(finish, tz).time;
    return {
      totalMinutes: total,
      finishAt: finish,
      finishTime: time,
      fitsToday: true,
      overflowMinutes: 0,
      freeAfterMinutes: Math.round(freeAfter),
      breaks,
      message: msg("freeTime.finishBy", { time, minutes: total, freeAfterMinutes: Math.round(freeAfter) }),
    };
  }
  return {
    totalMinutes: total,
    finishAt: null,
    finishTime: null,
    fitsToday: false,
    overflowMinutes: overflow,
    freeAfterMinutes: 0,
    breaks,
    message: msg("freeTime.notToday", { minutes: total, overflowMinutes: overflow }),
  };
}
