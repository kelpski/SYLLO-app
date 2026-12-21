/**
 * Focus timer state machine (focus / pomodoro / stopwatch).
 *
 * Timestamp-based: the state stores *when* things started and how much time had accumulated
 * before the current running span — never a ticking counter. Any `now` can be passed in, so
 * the timer is exact after the app was suspended, killed, or the phone rebooted (state is
 * persisted as JSON; see `store.ts`). Pomodoro phase changes that happened while the app was in
 * the background are replayed at their exact boundary times by `advance()`.
 *
 * Pure and deterministic — every function takes `now` (epoch ms) and returns a new state.
 */

export type FocusMode = "focus" | "pomodoro" | "stopwatch";
export type SegmentKind = "focus" | "short_break" | "long_break";
/**
 * - `idle`     no session
 * - `running`  a focus segment is counting
 * - `break`    a break segment is counting
 * - `paused`   the current segment is paused (or waiting for the user to start the next one)
 * - `finished` session over (target reached, all cycles done, or stopped)
 */
export type TimerStatus = "idle" | "running" | "paused" | "break" | "finished";

export interface PomodoroSettings {
  focusMs: number;
  shortBreakMs: number;
  longBreakMs: number;
  /** A long break replaces every Nth short break. */
  longBreakEvery: number;
  /** Number of focus cycles, or null to continue until stopped. */
  cycles: number | null;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
}

export type TimerConfig =
  | { mode: "focus"; durationMs: number }
  | ({ mode: "pomodoro" } & PomodoroSettings)
  | { mode: "stopwatch"; maxMs: number };

export interface Segment {
  kind: SegmentKind;
  /** 1-based focus cycle number this segment belongs to. */
  cycle: number;
  /** Planned length, or null for the stopwatch. */
  durationMs: number | null;
  /** Time counted before `runningSince`. */
  accumulatedMs: number;
  /** Start of the current running span, or null while paused. */
  runningSince: number | null;
  /** When the segment first became current. */
  startedAt: number;
}

export interface SegmentLogEntry {
  kind: SegmentKind;
  cycle: number;
  startedAt: number;
  endedAt: number;
  /** Time actually counted (excludes pauses). */
  countedMs: number;
  /** True if it ended because its planned duration elapsed (vs. skipped / stopped). */
  completed: boolean;
}

export interface TimerState {
  schemaVersion: 1;
  sessionId: string | null;
  taskId: string | null;
  config: TimerConfig | null;
  status: TimerStatus;
  segment: Segment | null;
  completedFocusCycles: number;
  log: SegmentLogEntry[];
  startedAt: number | null;
  finishedAt: number | null;
  finishReason: "completed" | "stopped" | "limit" | null;
}

export const DEFAULT_POMODORO: PomodoroSettings = {
  focusMs: 25 * 60_000,
  shortBreakMs: 5 * 60_000,
  longBreakMs: 15 * 60_000,
  longBreakEvery: 4,
  cycles: 4,
  autoStartBreaks: true,
  autoStartFocus: false,
};

/** Stopwatch sessions end automatically after this long (forgotten timers). */
export const DEFAULT_STOPWATCH_MAX_MS = 6 * 60 * 60_000;

export const initialTimerState: TimerState = {
  schemaVersion: 1,
  sessionId: null,
  taskId: null,
  config: null,
  status: "idle",
  segment: null,
  completedFocusCycles: 0,
  log: [],
  startedAt: null,
  finishedAt: null,
  finishReason: null,
};

// ── helpers ───────────────────────────────────────────────────────────────────

export function segmentElapsed(segment: Segment | null, now: number): number {
  if (!segment) return 0;
  const running = segment.runningSince != null ? Math.max(0, now - segment.runningSince) : 0;
  const elapsed = segment.accumulatedMs + running;
  return segment.durationMs != null ? Math.min(elapsed, segment.durationMs) : elapsed;
}

function segmentLimit(state: TimerState, segment: Segment): number | null {
  if (segment.durationMs != null) return segment.durationMs;
  if (state.config?.mode === "stopwatch") return state.config.maxMs;
  return null;
}

function newSegment(kind: SegmentKind, cycle: number, durationMs: number | null, at: number, running: boolean): Segment {
  return { kind, cycle, durationMs, accumulatedMs: 0, runningSince: running ? at : null, startedAt: at };
}

function statusFor(segment: Segment): TimerStatus {
  if (segment.runningSince == null) return "paused";
  return segment.kind === "focus" ? "running" : "break";
}

function logSegment(state: TimerState, endedAt: number, countedMs: number, completed: boolean): SegmentLogEntry[] {
  const s = state.segment!;
  return [...state.log, { kind: s.kind, cycle: s.cycle, startedAt: s.startedAt, endedAt, countedMs, completed }];
}

function finish(state: TimerState, at: number, reason: NonNullable<TimerState["finishReason"]>): TimerState {
  return { ...state, status: "finished", segment: null, finishedAt: at, finishReason: reason };
}

/** What comes after the current segment ends at `at` (pomodoro only). */
function nextPomodoroSegment(state: TimerState, cfg: PomodoroSettings, at: number, focusCompleted: boolean): TimerState {
  const s = state.segment!;
  if (s.kind === "focus") {
    const completed = state.completedFocusCycles + (focusCompleted ? 1 : 0);
    if (cfg.cycles != null && completed >= cfg.cycles) {
      return finish({ ...state, completedFocusCycles: completed }, at, "completed");
    }
    const long = completed > 0 && completed % cfg.longBreakEvery === 0;
    const seg = newSegment(long ? "long_break" : "short_break", s.cycle, long ? cfg.longBreakMs : cfg.shortBreakMs, at, cfg.autoStartBreaks);
    return { ...state, completedFocusCycles: completed, segment: seg, status: statusFor(seg) };
  }
  const seg = newSegment("focus", s.cycle + 1, cfg.focusMs, at, cfg.autoStartFocus);
  return { ...state, segment: seg, status: statusFor(seg) };
}

/** Ends the current segment at `at`, logging it, and moves to whatever comes next. */
function endSegment(state: TimerState, at: number, completed: boolean): TimerState {
  const s = state.segment;
  const cfg = state.config;
  if (!s || !cfg) return state;
  const counted = segmentElapsed(s, at);
  const withLog: TimerState = { ...state, log: logSegment(state, at, counted, completed) };
  if (cfg.mode === "pomodoro") return nextPomodoroSegment(withLog, cfg, at, completed);
  if (cfg.mode === "focus") {
    return finish({ ...withLog, completedFocusCycles: completed ? 1 : 0 }, at, completed ? "completed" : "stopped");
  }
  return finish(withLog, at, completed ? "limit" : "stopped");
}

// ── commands ──────────────────────────────────────────────────────────────────

/**
 * Applies every boundary that has passed by `now` (e.g. the app was backgrounded through the
 * end of a focus block and a whole break). Idempotent.
 */
export function advance(state: TimerState, now: number): TimerState {
  let s = state;
  // Bounded loop: each iteration ends one segment.
  for (let i = 0; i < 10_000; i++) {
    const seg = s.segment;
    if (!seg || seg.runningSince == null || (s.status !== "running" && s.status !== "break")) return s;
    const limit = segmentLimit(s, seg);
    if (limit == null) return s;
    const endsAt = seg.runningSince + (limit - seg.accumulatedMs);
    if (now < endsAt) return s;
    s = endSegment({ ...s, segment: { ...seg } }, endsAt, true);
  }
  return s;
}

export interface StartOptions {
  sessionId?: string | null;
  taskId?: string | null;
}

export function start(config: TimerConfig, now: number, opts: StartOptions = {}): TimerState {
  validateConfig(config);
  const seg =
    config.mode === "focus"
      ? newSegment("focus", 1, config.durationMs, now, true)
      : config.mode === "pomodoro"
        ? newSegment("focus", 1, config.focusMs, now, true)
        : newSegment("focus", 1, null, now, true);
  return {
    ...initialTimerState,
    sessionId: opts.sessionId ?? null,
    taskId: opts.taskId ?? null,
    config,
    status: "running",
    segment: seg,
    startedAt: now,
  };
}

export function pause(state: TimerState, now: number): TimerState {
  const s = advance(state, now);
  const seg = s.segment;
  if (!seg || seg.runningSince == null) return s;
  const paused: Segment = { ...seg, accumulatedMs: segmentElapsed(seg, now), runningSince: null };
  return { ...s, segment: paused, status: "paused" };
}

/** Resumes a paused segment, or starts the next segment that is waiting for the user. */
export function resume(state: TimerState, now: number): TimerState {
  const s = advance(state, now);
  const seg = s.segment;
  if (!seg || seg.runningSince != null || s.status !== "paused") return s;
  const running: Segment = { ...seg, runningSince: now };
  return { ...s, segment: running, status: statusFor(running) };
}

/** Ends the current segment early (skip break / finish focus block now). */
export function skip(state: TimerState, now: number): TimerState {
  const s = advance(state, now);
  if (!s.segment || s.status === "finished" || s.status === "idle") return s;
  return endSegment(s, now, false);
}

/** Stops the session, keeping the focus time counted so far. */
export function stop(state: TimerState, now: number): TimerState {
  const s = advance(state, now);
  if (s.status === "finished" || s.status === "idle") return s;
  if (!s.segment) return finish(s, now, "stopped");
  const counted = segmentElapsed(s.segment, now);
  return finish({ ...s, log: logSegment(s, now, counted, false) }, now, "stopped");
}

export function reset(): TimerState {
  return initialTimerState;
}

// ── selectors ─────────────────────────────────────────────────────────────────

export interface TimerView {
  status: TimerStatus;
  segmentKind: SegmentKind | null;
  cycle: number;
  elapsedMs: number;
  /** null for the stopwatch. */
  remainingMs: number | null;
  /** 0..1 within the current segment (stopwatch: within its max). */
  progress: number;
  /** Absolute time the running segment ends — for notifications / Live Activities. */
  endsAt: number | null;
  totalFocusMs: number;
  completedFocusCycles: number;
}

export function totalFocusMs(state: TimerState, now: number): number {
  const logged = state.log.filter((l) => l.kind === "focus").reduce((sum, l) => sum + l.countedMs, 0);
  const current = state.segment?.kind === "focus" ? segmentElapsed(state.segment, now) : 0;
  return logged + current;
}

export function view(state: TimerState, now: number): TimerView {
  const s = advance(state, now);
  const seg = s.segment;
  const elapsed = segmentElapsed(seg, now);
  const limit = seg ? segmentLimit(s, seg) : null;
  return {
    status: s.status,
    segmentKind: seg?.kind ?? null,
    cycle: seg?.cycle ?? s.completedFocusCycles,
    elapsedMs: elapsed,
    remainingMs: seg?.durationMs != null ? Math.max(0, seg.durationMs - elapsed) : null,
    progress: limit ? Math.min(1, elapsed / limit) : s.status === "finished" ? 1 : 0,
    endsAt: seg && seg.runningSince != null && limit != null ? seg.runningSince + (limit - seg.accumulatedMs) : null,
    totalFocusMs: totalFocusMs(s, now),
    completedFocusCycles: s.completedFocusCycles,
  };
}

// ── persistence helpers ───────────────────────────────────────────────────────

export function validateConfig(config: TimerConfig): void {
  const positive = (n: number, name: string) => {
    if (!Number.isFinite(n) || n <= 0) throw new RangeError(`${name} must be a positive number of milliseconds.`);
  };
  if (config.mode === "focus") positive(config.durationMs, "durationMs");
  else if (config.mode === "stopwatch") positive(config.maxMs, "maxMs");
  else {
    positive(config.focusMs, "focusMs");
    positive(config.shortBreakMs, "shortBreakMs");
    positive(config.longBreakMs, "longBreakMs");
    if (!Number.isInteger(config.longBreakEvery) || config.longBreakEvery < 1) throw new RangeError("longBreakEvery must be ≥ 1.");
    if (config.cycles != null && (!Number.isInteger(config.cycles) || config.cycles < 1)) throw new RangeError("cycles must be ≥ 1.");
  }
}

export function serialize(state: TimerState): string {
  return JSON.stringify(state);
}

/** Parses persisted state; returns the idle state for anything unreadable or from another schema. */
export function deserialize(json: string | null | undefined): TimerState {
  if (!json) return initialTimerState;
  try {
    const parsed = JSON.parse(json) as Partial<TimerState>;
    if (parsed?.schemaVersion !== 1 || typeof parsed.status !== "string") return initialTimerState;
    return { ...initialTimerState, ...parsed } as TimerState;
  } catch {
    return initialTimerState;
  }
}
