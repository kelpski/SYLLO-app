/**
 * Focus timer state machine. Time is derived from wall-clock timestamps (never by counting
 * ticks), so the timer stays exact when the tab sleeps, the laptop is closed or the page is
 * reloaded. State is plain JSON, persisted to localStorage (`serialize` / `parseTimerState`).
 */

export type TimerMode = "pomodoro" | "custom" | "stopwatch";
export type TimerPhase = "focus" | "break" | "long_break";
export type TimerStatus = "idle" | "running" | "paused" | "phase_done";

export interface PomodoroConfig {
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesBeforeLongBreak: number;
}

export const DEFAULT_POMODORO: PomodoroConfig = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, cyclesBeforeLongBreak: 4 };

export interface TimerState {
  v: 1;
  mode: TimerMode;
  phase: TimerPhase;
  status: TimerStatus;
  /** Epoch ms when the current running segment started (null unless running). */
  segmentStartedAt: number | null;
  /** Ms of the current phase accumulated before the current segment. */
  phaseElapsedMs: number;
  /** Ms of focus from phases that already ended. */
  focusDoneMs: number;
  /** Epoch ms of the very first start of this session. */
  sessionStartedAt: number | null;
  /** Completed focus phases (pomodoro cycles). */
  cycles: number;
  /** Custom-mode focus length in minutes. */
  customMinutes: number;
  pomodoro: PomodoroConfig;
  taskId: string | null;
  /** study_sessions row created for this run (null until saved). */
  sessionId: string | null;
  notes: string;
}

export function initialTimer(mode: TimerMode = "pomodoro", overrides: Partial<TimerState> = {}): TimerState {
  return {
    v: 1,
    mode,
    phase: "focus",
    status: "idle",
    segmentStartedAt: null,
    phaseElapsedMs: 0,
    focusDoneMs: 0,
    sessionStartedAt: null,
    cycles: 0,
    customMinutes: 45,
    pomodoro: DEFAULT_POMODORO,
    taskId: null,
    sessionId: null,
    notes: "",
    ...overrides,
  };
}

const MIN = 60_000;

/** Target length of the current phase in ms (null for the stopwatch). */
export function phaseTargetMs(s: TimerState): number | null {
  if (s.mode === "stopwatch") return null;
  if (s.mode === "custom") return s.customMinutes * MIN;
  if (s.phase === "focus") return s.pomodoro.focusMinutes * MIN;
  if (s.phase === "break") return s.pomodoro.breakMinutes * MIN;
  return s.pomodoro.longBreakMinutes * MIN;
}

/** Elapsed ms of the current phase, capped at its target. */
export function phaseElapsedMs(s: TimerState, now: number): number {
  const running = s.status === "running" && s.segmentStartedAt !== null ? Math.max(0, now - s.segmentStartedAt) : 0;
  const total = s.phaseElapsedMs + running;
  const target = phaseTargetMs(s);
  return target === null ? total : Math.min(total, target);
}

export function remainingMs(s: TimerState, now: number): number | null {
  const target = phaseTargetMs(s);
  return target === null ? null : Math.max(0, target - phaseElapsedMs(s, now));
}

/** Total focused ms in this session (breaks excluded). */
export function focusMs(s: TimerState, now: number): number {
  return s.focusDoneMs + (s.phase === "focus" ? phaseElapsedMs(s, now) : 0);
}

/** Epoch ms when the current phase will end if it keeps running (null when not applicable). */
export function estimatedFinish(s: TimerState, now: number): number | null {
  const rem = remainingMs(s, now);
  if (rem === null || s.status === "idle" || s.status === "phase_done") return null;
  return now + rem;
}

export function start(s: TimerState, now: number): TimerState {
  if (s.status === "running") return s;
  return { ...s, status: "running", segmentStartedAt: now, sessionStartedAt: s.sessionStartedAt ?? now };
}

export function pause(s: TimerState, now: number): TimerState {
  if (s.status !== "running") return s;
  return { ...s, status: "paused", phaseElapsedMs: phaseElapsedMs(s, now), segmentStartedAt: null };
}

export const resume = start;

/**
 * Resolves the phase end lazily: if the phase target was reached (possibly while the tab was
 * asleep), the phase is closed exactly at its target and the timer waits in `phase_done`.
 */
export function settle(s: TimerState, now: number): TimerState {
  if (s.status !== "running") return s;
  const target = phaseTargetMs(s);
  if (target === null) return s;
  if (phaseElapsedMs(s, now) < target) return s;
  return { ...s, status: "phase_done", phaseElapsedMs: target, segmentStartedAt: null };
}

/** Next pomodoro phase after the current one finished (or was skipped). */
export function nextPhase(s: TimerState): { phase: TimerPhase; cycles: number } {
  if (s.phase !== "focus") return { phase: "focus", cycles: s.cycles };
  const cycles = s.cycles + 1;
  const long = cycles % Math.max(1, s.pomodoro.cyclesBeforeLongBreak) === 0;
  return { phase: long ? "long_break" : "break", cycles };
}

/** Moves to the next phase (pomodoro), banking focus time. Custom/stopwatch: no-op. */
export function advance(s: TimerState, now: number, autoStart = true): TimerState {
  if (s.mode !== "pomodoro") return s;
  const settled = pause(settle(s, now), now);
  const banked = settled.phase === "focus" ? settled.focusDoneMs + settled.phaseElapsedMs : settled.focusDoneMs;
  const { phase, cycles } = nextPhase(settled);
  const next: TimerState = { ...settled, phase, cycles, focusDoneMs: banked, phaseElapsedMs: 0, status: "idle", segmentStartedAt: null };
  return autoStart ? start(next, now) : next;
}

/** Freezes the session for the end-of-session questions; returns focused minutes (rounded). */
export function finish(s: TimerState, now: number): { state: TimerState; focusedMinutes: number; endedAt: number } {
  const settled = pause(settle(s, now), now);
  const focusedMinutes = Math.round(focusMs(settled, now) / MIN);
  return { state: { ...settled, status: "paused" }, focusedMinutes, endedAt: now };
}

export function reset(s: TimerState): TimerState {
  return initialTimer(s.mode, { customMinutes: s.customMinutes, pomodoro: s.pomodoro, taskId: s.taskId });
}

export function setMode(s: TimerState, mode: TimerMode): TimerState {
  if (s.status !== "idle" || s.sessionStartedAt !== null) return s;
  return { ...s, mode, phase: "focus" };
}

/** mm:ss or h:mm:ss */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export const TIMER_STORAGE_KEY = "syllo.focus.timer.v1";

export function serialize(s: TimerState): string {
  return JSON.stringify(s);
}

const num = (v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = <T extends string>(v: unknown, values: readonly T[], fallback: T): T => ((values as readonly unknown[]).includes(v) ? (v as T) : fallback);

/** Defensive parse of persisted state (corrupt or foreign data → null). */
export function parseTimerState(raw: string | null | undefined): TimerState | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.v !== 1) return null;
  const p = (d.pomodoro && typeof d.pomodoro === "object" ? d.pomodoro : {}) as Record<string, unknown>;
  const status = oneOf(d.status, ["idle", "running", "paused", "phase_done"] as const, "idle");
  const segmentStartedAt = typeof d.segmentStartedAt === "number" && Number.isFinite(d.segmentStartedAt) ? d.segmentStartedAt : null;
  return {
    v: 1,
    mode: oneOf(d.mode, ["pomodoro", "custom", "stopwatch"] as const, "pomodoro"),
    phase: oneOf(d.phase, ["focus", "break", "long_break"] as const, "focus"),
    // A "running" state without a start time cannot be resumed exactly: treat it as paused.
    status: status === "running" && segmentStartedAt === null ? "paused" : status,
    segmentStartedAt: status === "running" ? segmentStartedAt : null,
    phaseElapsedMs: num(d.phaseElapsedMs, 0),
    focusDoneMs: num(d.focusDoneMs, 0),
    sessionStartedAt: typeof d.sessionStartedAt === "number" ? d.sessionStartedAt : null,
    cycles: Math.floor(num(d.cycles, 0, 0, 1000)),
    customMinutes: Math.round(num(d.customMinutes, 45, 1, 600)),
    pomodoro: {
      focusMinutes: Math.round(num(p.focusMinutes, DEFAULT_POMODORO.focusMinutes, 1, 180)),
      breakMinutes: Math.round(num(p.breakMinutes, DEFAULT_POMODORO.breakMinutes, 1, 60)),
      longBreakMinutes: Math.round(num(p.longBreakMinutes, DEFAULT_POMODORO.longBreakMinutes, 1, 90)),
      cyclesBeforeLongBreak: Math.round(num(p.cyclesBeforeLongBreak, DEFAULT_POMODORO.cyclesBeforeLongBreak, 1, 12)),
    },
    taskId: typeof d.taskId === "string" ? d.taskId : null,
    sessionId: typeof d.sessionId === "string" ? d.sessionId : null,
    notes: typeof d.notes === "string" ? d.notes.slice(0, 5000) : "",
  };
}
