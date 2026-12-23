import { describe, expect, it } from "vitest";
import {
  advance,
  estimatedFinish,
  finish,
  focusMs,
  formatClock,
  initialTimer,
  parseTimerState,
  pause,
  phaseElapsedMs,
  remainingMs,
  resume,
  serialize,
  settle,
  start,
} from "./timer";

const MIN = 60_000;
const T0 = Date.UTC(2026, 2, 2, 15, 0, 0);

describe("focus timer", () => {
  it("derives time from timestamps across pauses", () => {
    let s = start(initialTimer("custom", { customMinutes: 30 }), T0);
    expect(remainingMs(s, T0 + 10 * MIN)).toBe(20 * MIN);
    s = pause(s, T0 + 10 * MIN);
    // time passing while paused does not count
    expect(phaseElapsedMs(s, T0 + 60 * MIN)).toBe(10 * MIN);
    s = resume(s, T0 + 60 * MIN);
    expect(remainingMs(s, T0 + 65 * MIN)).toBe(15 * MIN);
    expect(estimatedFinish(s, T0 + 65 * MIN)).toBe(T0 + 80 * MIN);
  });

  it("stays exact after the tab slept past the end of a phase", () => {
    const s = start(initialTimer("pomodoro"), T0);
    const later = settle(s, T0 + 3 * 60 * MIN); // woke up 3 h later
    expect(later.status).toBe("phase_done");
    expect(phaseElapsedMs(later, T0 + 3 * 60 * MIN)).toBe(25 * MIN);
    expect(focusMs(later, T0 + 3 * 60 * MIN)).toBe(25 * MIN);
  });

  it("cycles pomodoro phases and banks only focus time", () => {
    let s = start(initialTimer("pomodoro", { pomodoro: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 2 } }), T0);
    let now = T0 + 25 * MIN;
    s = advance(s, now); // → break
    expect([s.phase, s.cycles, s.status]).toEqual(["break", 1, "running"]);
    now += 5 * MIN;
    s = advance(s, now); // → focus
    now += 25 * MIN;
    s = advance(s, now); // → long break after 2 cycles
    expect(s.phase).toBe("long_break");
    expect(focusMs(s, now + 10 * MIN)).toBe(50 * MIN);
  });

  it("stopwatch counts up without a target; finish returns focused minutes", () => {
    const s = start(initialTimer("stopwatch"), T0);
    expect(remainingMs(s, T0 + 5 * MIN)).toBeNull();
    const done = finish(s, T0 + 47 * MIN + 31_000);
    expect(done.focusedMinutes).toBe(48);
    expect(done.state.status).toBe("paused");
  });

  it("formats the clock", () => {
    expect(formatClock(65_000)).toBe("01:05");
    expect(formatClock(3 * 3600_000 + 61_000)).toBe("3:01:01");
    expect(formatClock(-5)).toBe("00:00");
  });
});

describe("timer persistence", () => {
  it("round-trips through serialize/parse", () => {
    const s = start(initialTimer("custom", { customMinutes: 50, taskId: "t1", notes: "Ch. 3" }), T0);
    expect(parseTimerState(serialize(s))).toEqual(s);
  });

  it("rejects corrupt or foreign data and repairs impossible states", () => {
    expect(parseTimerState("{nope")).toBeNull();
    expect(parseTimerState(JSON.stringify({ v: 2 }))).toBeNull();
    expect(parseTimerState(null)).toBeNull();
    const repaired = parseTimerState(JSON.stringify({ v: 1, status: "running", segmentStartedAt: "x", customMinutes: 99999, mode: "weird" }));
    expect(repaired).toMatchObject({ status: "paused", segmentStartedAt: null, customMinutes: 600, mode: "pomodoro" });
  });
});
