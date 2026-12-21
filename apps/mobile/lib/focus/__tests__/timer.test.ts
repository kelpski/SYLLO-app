import { describe, expect, it } from "vitest";

import {
  DEFAULT_POMODORO,
  advance,
  deserialize,
  initialTimerState,
  pause,
  resume,
  serialize,
  skip,
  start,
  stop,
  view,
  type TimerConfig,
} from "../timer";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 21, 15, 0, 0);

describe("focus mode", () => {
  const cfg: TimerConfig = { mode: "focus", durationMs: 30 * MIN };

  it("counts down from absolute timestamps", () => {
    const s = start(cfg, T0);
    expect(view(s, T0 + 10 * MIN)).toMatchObject({ status: "running", elapsedMs: 10 * MIN, remainingMs: 20 * MIN, endsAt: T0 + 30 * MIN });
    expect(view(s, T0 + 15 * MIN).progress).toBeCloseTo(0.5);
  });

  it("excludes paused time and shifts the end time", () => {
    let s = start(cfg, T0);
    s = pause(s, T0 + 10 * MIN);
    expect(view(s, T0 + 50 * MIN)).toMatchObject({ status: "paused", elapsedMs: 10 * MIN, endsAt: null });
    s = resume(s, T0 + 50 * MIN);
    expect(view(s, T0 + 60 * MIN)).toMatchObject({ elapsedMs: 20 * MIN, endsAt: T0 + 70 * MIN });
  });

  it("finishes exactly at the target even if observed much later (background)", () => {
    const s = advance(start(cfg, T0), T0 + 5 * 60 * MIN);
    expect(s.status).toBe("finished");
    expect(s.finishedAt).toBe(T0 + 30 * MIN);
    expect(s.finishReason).toBe("completed");
    expect(view(s, T0 + 6 * 60 * MIN).totalFocusMs).toBe(30 * MIN);
  });

  it("stop keeps partial focus time", () => {
    const s = stop(start(cfg, T0), T0 + 12 * MIN);
    expect(s).toMatchObject({ status: "finished", finishReason: "stopped", finishedAt: T0 + 12 * MIN });
    expect(view(s, T0 + 20 * MIN).totalFocusMs).toBe(12 * MIN);
  });
});

describe("pomodoro", () => {
  const cfg: TimerConfig = { mode: "pomodoro", ...DEFAULT_POMODORO }; // 25/5/15, 4 cycles, breaks auto, focus manual

  it("auto-starts a short break at the exact boundary", () => {
    const s = advance(start(cfg, T0), T0 + 27 * MIN);
    expect(s.status).toBe("break");
    expect(s.segment).toMatchObject({ kind: "short_break", startedAt: T0 + 25 * MIN });
    expect(view(s, T0 + 27 * MIN)).toMatchObject({ elapsedMs: 2 * MIN, remainingMs: 3 * MIN, completedFocusCycles: 1 });
  });

  it("waits for the user after a break when autoStartFocus is off", () => {
    const s = advance(start(cfg, T0), T0 + 2 * 60 * MIN);
    expect(s.status).toBe("paused");
    expect(s.segment).toMatchObject({ kind: "focus", cycle: 2, startedAt: T0 + 30 * MIN, accumulatedMs: 0 });
    const r = resume(s, T0 + 2 * 60 * MIN);
    expect(view(r, T0 + 2 * 60 * MIN + 5 * MIN)).toMatchObject({ status: "running", elapsedMs: 5 * MIN });
  });

  it("replays several phases that passed in the background and uses a long break every 4th", () => {
    const auto: TimerConfig = { ...cfg, autoStartFocus: true, cycles: null };
    // 4 × (25 + break) : 25+5, 25+5, 25+5, 25 → long break starts at 115 min
    const s = advance(start(auto, T0), T0 + 116 * MIN);
    expect(s.completedFocusCycles).toBe(4);
    expect(s.segment).toMatchObject({ kind: "long_break", startedAt: T0 + 115 * MIN });
    expect(s.log.map((l) => l.kind)).toEqual(["focus", "short_break", "focus", "short_break", "focus", "short_break", "focus"]);
    expect(view(s, T0 + 116 * MIN).totalFocusMs).toBe(100 * MIN);
  });

  it("finishes after the configured number of cycles", () => {
    const two: TimerConfig = { ...cfg, cycles: 2, autoStartFocus: true };
    const s = advance(start(two, T0), T0 + 10 * 60 * MIN);
    expect(s).toMatchObject({ status: "finished", completedFocusCycles: 2, finishedAt: T0 + 55 * MIN, finishReason: "completed" });
  });

  it("skip during a break moves on to the next focus block", () => {
    let s = advance(start(cfg, T0), T0 + 26 * MIN);
    s = skip(s, T0 + 26 * MIN);
    expect(s.segment).toMatchObject({ kind: "focus", cycle: 2 });
    expect(s.status).toBe("paused");
    expect(s.log.at(-1)).toMatchObject({ kind: "short_break", countedMs: 1 * MIN, completed: false });
  });

  it("skipping a focus block early does not count it as a completed cycle", () => {
    const s = skip(start(cfg, T0), T0 + 10 * MIN);
    expect(s.completedFocusCycles).toBe(0);
    expect(s.segment?.kind).toBe("short_break");
    expect(view(s, T0 + 10 * MIN).totalFocusMs).toBe(10 * MIN);
  });

  it("pausing during a break freezes it", () => {
    let s = advance(start(cfg, T0), T0 + 26 * MIN);
    s = pause(s, T0 + 26 * MIN);
    expect(advance(s, T0 + 3 * 60 * MIN).segment).toMatchObject({ kind: "short_break", accumulatedMs: 1 * MIN });
    s = resume(s, T0 + 3 * 60 * MIN);
    expect(s.status).toBe("break");
  });
});

describe("stopwatch", () => {
  it("counts up and auto-ends at the safety limit", () => {
    const s = start({ mode: "stopwatch", maxMs: 60 * MIN }, T0);
    expect(view(s, T0 + 10 * MIN)).toMatchObject({ elapsedMs: 10 * MIN, remainingMs: null });
    const done = advance(s, T0 + 5 * 60 * MIN);
    expect(done).toMatchObject({ status: "finished", finishReason: "limit", finishedAt: T0 + 60 * MIN });
  });
});

describe("validation and persistence", () => {
  it("rejects invalid configs", () => {
    expect(() => start({ mode: "focus", durationMs: 0 }, T0)).toThrow(RangeError);
    expect(() => start({ mode: "pomodoro", ...DEFAULT_POMODORO, longBreakEvery: 0 }, T0)).toThrow(RangeError);
  });

  it("round-trips through JSON and resumes accurately after a 'restart'", () => {
    const s = start({ mode: "focus", durationMs: 45 * MIN }, T0, { sessionId: "s1", taskId: "t1" });
    const restored = deserialize(serialize(s));
    expect(restored).toEqual(s);
    expect(view(restored, T0 + 20 * MIN).remainingMs).toBe(25 * MIN);
  });

  it("falls back to idle for corrupt or foreign data", () => {
    expect(deserialize("{nope")).toEqual(initialTimerState);
    expect(deserialize(JSON.stringify({ schemaVersion: 99 }))).toEqual(initialTimerState);
    expect(deserialize(null)).toEqual(initialTimerState);
  });

  it("commands on an idle timer are no-ops", () => {
    expect(pause(initialTimerState, T0)).toEqual(initialTimerState);
    expect(resume(initialTimerState, T0)).toEqual(initialTimerState);
    expect(stop(initialTimerState, T0)).toEqual(initialTimerState);
  });
});
