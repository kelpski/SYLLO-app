/**
 * Smart rescheduling: given the current plan and something that changed (a missed session, a
 * session that ran over, a task completed early, new homework, a new event), produce a
 * reviewable {@link ScheduleProposal}. Nothing is applied until the caller calls
 * {@link applyProposal}; {@link invertProposal} gives the undo.
 *
 * The proposal is computed by re-running the (stable) scheduler on the updated state and
 * diffing its flexible sessions against the current ones. Fixed events and fixed sessions
 * (locked / manual / in progress) are never moved or removed.
 */
import { addMinutes, intervalMinutes } from "@syllo/utils";
import { type Conflict, detectConflicts } from "./conflicts";
import type { PriorityConfig } from "./priority";
import { type ScheduleResult, generateSchedule, isFixedSession } from "./scheduler";
import {
  type EngineEvent,
  type EngineStudySession,
  type EngineTask,
  type Message,
  type StudyPreferences,
  msg,
} from "./types";

export type RescheduleChange =
  | { kind: "missed_session"; sessionId: string }
  | {
      kind: "session_overran";
      sessionId: string;
      extraMinutes: number;
      /** Whether the session is finished (default true). */
      completed?: boolean;
      /** Set when the caller already added the studied minutes to the task (default false). */
      progressRecorded?: boolean;
    }
  | { kind: "task_completed"; taskId: string }
  | { kind: "task_added"; task: EngineTask }
  | { kind: "event_added"; event: EngineEvent };

export interface RescheduleInput {
  now: Date;
  tasks: readonly EngineTask[];
  events: readonly EngineEvent[];
  /** Current plan. */
  sessions: readonly EngineStudySession[];
  preferences: StudyPreferences;
  changes?: readonly RescheduleChange[];
  horizonDays?: number;
  priorityConfig?: Partial<PriorityConfig>;
}

export interface SessionSnapshot {
  sessionId: string;
  taskId: string | null;
  start: Date;
  end: Date;
  kind: "work" | "revision";
}

export interface SessionMove {
  sessionId: string;
  taskId: string | null;
  from: { start: Date; end: Date };
  to: { start: Date; end: Date };
}

export interface ScheduleProposal {
  moves: SessionMove[];
  creates: SessionSnapshot[];
  removals: SessionSnapshot[];
  /** Ids of flexible sessions that stay exactly as they are. */
  unchanged: string[];
  /** Conflicts remaining in the proposed plan (e.g. an overrun overlapping a fixed event). */
  conflicts: Conflict[];
  explanation: Message[];
  impact: {
    deadlinesAtRisk: Array<{ taskId: string; shortfallMinutes: number; deadline: Date | null }>;
    minutesMoved: number;
  };
  /** True when the proposal changes nothing. */
  isEmpty: boolean;
}

export interface RescheduleOutput {
  proposal: ScheduleProposal;
  /** The full re-planned schedule (for previews). */
  schedule: ScheduleResult;
  /** State after applying `changes` (what the proposal was computed against). */
  tasks: EngineTask[];
  sessions: EngineStudySession[];
  events: EngineEvent[];
}

const snapshot = (s: { id: string; taskId: string | null; start: Date; end: Date; kind?: "work" | "revision" }): SessionSnapshot => ({
  sessionId: s.id,
  taskId: s.taskId,
  start: s.start,
  end: s.end,
  kind: s.kind ?? "work",
});

/** Applies the changes to a copy of the state (pure). */
export function applyChanges(
  input: Pick<RescheduleInput, "tasks" | "events" | "sessions">,
  changes: readonly RescheduleChange[],
): { tasks: EngineTask[]; sessions: EngineStudySession[]; events: EngineEvent[]; explanation: Message[] } {
  let tasks = input.tasks.map((t) => ({ ...t }));
  let sessions = input.sessions.map((s) => ({ ...s }));
  const events = input.events.map((e) => ({ ...e }));
  const explanation: Message[] = [];
  for (const change of changes) {
    switch (change.kind) {
      case "missed_session": {
        const s = sessions.find((x) => x.id === change.sessionId);
        if (!s) break;
        s.status = "missed";
        explanation.push(msg("reschedule.explanation.missedSession", { taskId: s.taskId ?? "", minutes: intervalMinutes(s) }));
        break;
      }
      case "session_overran": {
        const s = sessions.find((x) => x.id === change.sessionId);
        if (!s) break;
        const planned = intervalMinutes(s);
        s.end = addMinutes(s.end, change.extraMinutes);
        s.status = change.completed === false ? "in_progress" : "completed";
        s.actualMinutes = planned + change.extraMinutes;
        if (!change.progressRecorded && s.taskId && s.status === "completed") {
          tasks = tasks.map((t) =>
            t.id === s.taskId ? { ...t, actualMinutes: (t.actualMinutes ?? 0) + planned + change.extraMinutes } : t,
          );
        }
        explanation.push(msg("reschedule.explanation.sessionOverran", { minutes: change.extraMinutes, taskId: s.taskId ?? "" }));
        break;
      }
      case "task_completed": {
        tasks = tasks.map((t) => (t.id === change.taskId ? { ...t, status: "completed" } : t));
        explanation.push(msg("reschedule.explanation.taskCompleted", { taskId: change.taskId }));
        break;
      }
      case "task_added": {
        tasks = [...tasks.filter((t) => t.id !== change.task.id), { ...change.task }];
        explanation.push(msg("reschedule.explanation.newTask", { taskId: change.task.id }));
        break;
      }
      case "event_added": {
        events.push({ ...change.event });
        explanation.push(msg("reschedule.explanation.newEvent", { eventId: change.event.id, eventType: change.event.type }));
        break;
      }
    }
  }
  // Flexible sessions of completed tasks are no longer needed.
  const done = new Set(tasks.filter((t) => t.status === "completed" || t.status === "archived").map((t) => t.id));
  sessions = sessions.filter((s) => !(s.taskId && done.has(s.taskId) && !isFixedSession(s) && s.status === "planned"));
  return { tasks, sessions, events, explanation };
}

export function proposeReschedule(input: RescheduleInput): RescheduleOutput {
  const changes = input.changes ?? [];
  const state = applyChanges(input, changes);
  const schedule = generateSchedule({
    now: input.now,
    tasks: state.tasks,
    events: state.events,
    sessions: state.sessions,
    preferences: input.preferences,
    horizonDays: input.horizonDays,
    priorityConfig: input.priorityConfig,
    stability: true,
  });

  // Current movable sessions (from the ORIGINAL plan, so removals of completed tasks show up).
  const nowMs = input.now.getTime();
  const currentFlexible = input.sessions
    .filter((s) => !isFixedSession(s) && s.status === "planned" && s.start.getTime() >= nowMs)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || (a.id < b.id ? -1 : 1));
  const proposed = new Map(schedule.sessions.filter((s) => !s.fixed).map((s) => [s.id, s] as const));

  const moves: SessionMove[] = [];
  const removals: SessionSnapshot[] = [];
  const unchanged: string[] = [];
  for (const cur of currentFlexible) {
    const next = proposed.get(cur.id);
    if (!next) {
      removals.push(snapshot(cur));
    } else if (next.start.getTime() !== cur.start.getTime() || next.end.getTime() !== cur.end.getTime()) {
      moves.push({ sessionId: cur.id, taskId: cur.taskId, from: { start: cur.start, end: cur.end }, to: { start: next.start, end: next.end } });
    } else {
      unchanged.push(cur.id);
    }
  }
  const currentIds = new Set(currentFlexible.map((s) => s.id));
  const creates = schedule.sessions.filter((s) => !s.fixed && !currentIds.has(s.id)).map(snapshot);

  const conflicts = detectConflicts({
    events: state.events,
    sessions: schedule.sessions.map((s) => ({ id: s.id, taskId: s.taskId, start: s.start, end: s.end })),
    tasks: state.tasks,
    preferences: input.preferences,
    now: input.now,
  });

  const minutesMoved =
    moves.reduce((s, m) => s + intervalMinutes(m.to), 0) + creates.reduce((s, c) => s + intervalMinutes(c), 0);
  const explanation = [...state.explanation];
  explanation.push(
    msg("reschedule.summary", { moves: moves.length, creates: creates.length, removals: removals.length }),
  );
  if (schedule.unschedulable.length > 0) {
    explanation.push(msg("reschedule.explanation.deadlinesAtRisk", { count: schedule.unschedulable.length }));
  }

  return {
    proposal: {
      moves,
      creates,
      removals,
      unchanged: unchanged.sort(),
      conflicts,
      explanation,
      impact: {
        deadlinesAtRisk: schedule.unschedulable.map((u) => ({
          taskId: u.taskId,
          shortfallMinutes: u.shortfallMinutes,
          deadline: u.deadline,
        })),
        minutesMoved: Math.round(minutesMoved),
      },
      isEmpty: moves.length === 0 && creates.length === 0 && removals.length === 0,
    },
    schedule,
    tasks: state.tasks,
    sessions: state.sessions,
    events: state.events,
  };
}

/**
 * Applies a proposal to a list of sessions (pure). Fixed sessions are never touched, even if
 * the proposal (e.g. a tampered one) names them.
 */
export function applyProposal(
  sessions: readonly EngineStudySession[],
  proposal: Pick<ScheduleProposal, "moves" | "creates" | "removals">,
): EngineStudySession[] {
  const fixedIds = new Set(sessions.filter(isFixedSession).map((s) => s.id));
  const removeIds = new Set(proposal.removals.map((r) => r.sessionId).filter((id) => !fixedIds.has(id)));
  const moveById = new Map(proposal.moves.filter((m) => !fixedIds.has(m.sessionId)).map((m) => [m.sessionId, m] as const));
  const out: EngineStudySession[] = [];
  for (const s of sessions) {
    if (removeIds.has(s.id)) continue;
    const m = moveById.get(s.id);
    out.push(m ? { ...s, start: m.to.start, end: m.to.end } : { ...s });
  }
  const existing = new Set(out.map((s) => s.id));
  for (const c of proposal.creates) {
    if (existing.has(c.sessionId)) continue;
    out.push({
      id: c.sessionId,
      taskId: c.taskId,
      start: c.start,
      end: c.end,
      status: "planned",
      locked: false,
      source: "auto",
      kind: c.kind,
    });
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || (a.id < b.id ? -1 : 1));
}

/** The undo of a proposal: moves reversed, creates ↔ removals swapped. */
export function invertProposal<P extends Pick<ScheduleProposal, "moves" | "creates" | "removals">>(
  proposal: P,
): Pick<ScheduleProposal, "moves" | "creates" | "removals"> {
  return {
    moves: proposal.moves.map((m) => ({ sessionId: m.sessionId, taskId: m.taskId, from: m.to, to: m.from })),
    creates: proposal.removals.map((r) => ({ ...r })),
    removals: proposal.creates.map((c) => ({ ...c })),
  };
}
