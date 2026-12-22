import { describe, expect, it } from "vitest";
import { type EngineStudySession, applyProposal, generateSchedule, invertProposal, proposeReschedule } from "../src";
import { NOW, PREFS, at, event, fmt, session, task } from "./fixtures";

const toSessions = (r: ReturnType<typeof generateSchedule>): EngineStudySession[] =>
  r.sessions.map((s) => ({ id: s.id, taskId: s.taskId, start: s.start, end: s.end, status: "planned", locked: s.fixed, source: "auto", kind: s.kind }));

const baseTasks = [task("a", { dueDate: "2026-12-23", estimatedMinutes: 90 }), task("b", { dueDate: "2026-12-24", estimatedMinutes: 60 })];
const events = [event("train", "2026-12-21", "18:00", "19:30")];
const plan = toSessions(generateSchedule({ now: NOW, tasks: baseTasks, events, preferences: PREFS }));

describe("proposeReschedule", () => {
  it("no changes → empty proposal", () => {
    const { proposal } = proposeReschedule({ now: NOW, tasks: baseTasks, events, sessions: plan, preferences: PREFS });
    expect(proposal.isEmpty).toBe(true);
    expect(proposal.unchanged.length).toBe(plan.length);
  });

  it("missed session: its work is re-planned, other sessions stay put", () => {
    // Pretend the first session of "a" was earlier today and missed
    const missed = session("missed1", "a", "2026-12-21", "11:00", "11:45");
    const sessions = [missed, ...plan];
    const tasks = [task("a", { dueDate: "2026-12-23", estimatedMinutes: 135 }), baseTasks[1]!];
    const { proposal } = proposeReschedule({ now: NOW, tasks, events, sessions, preferences: PREFS, changes: [{ kind: "missed_session", sessionId: "missed1" }] });
    expect(proposal.explanation[0]).toEqual({ key: "reschedule.explanation.missedSession", params: { taskId: "a", minutes: 45 } });
    const created = proposal.creates.filter((c) => c.taskId === "a").reduce((s, c) => s + (c.end.getTime() - c.start.getTime()) / 60000, 0);
    expect(created).toBe(45);
    expect(proposal.unchanged.length).toBeGreaterThan(0);
    expect(proposal.removals).toEqual([]);
    expect(proposal.conflicts.filter((c) => c.severity === "error")).toEqual([]);
  });

  it("session ran 20 minutes over: following sessions move, fixed events untouched", () => {
    const first = plan[0]!;
    const now = new Date(first.end.getTime() + 20 * 60_000);
    const { proposal, sessions } = proposeReschedule({
      now,
      tasks: baseTasks,
      events,
      sessions: plan,
      preferences: PREFS,
      changes: [{ kind: "session_overran", sessionId: first.id, extraMinutes: 20 }],
    });
    const overran = sessions.find((s) => s.id === first.id)!;
    expect(overran.status).toBe("completed");
    expect(overran.end.getTime()).toBe(first.end.getTime() + 20 * 60_000);
    for (const m of proposal.moves) expect(m.to.start.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(proposal.moves.some((m) => m.sessionId === first.id)).toBe(false);
    expect(proposal.conflicts.filter((c) => c.severity === "error")).toEqual([]);
  });

  it("task completed early: its flexible sessions are removed", () => {
    const { proposal } = proposeReschedule({ now: NOW, tasks: baseTasks, events, sessions: plan, preferences: PREFS, changes: [{ kind: "task_completed", taskId: "b" }] });
    const bSessions = plan.filter((s) => s.taskId === "b").map((s) => s.id).sort();
    expect(proposal.removals.map((r) => r.sessionId).sort()).toEqual(bSessions);
    expect(proposal.creates).toEqual([]);
  });

  it("new homework: created sessions, deadlines at risk reported", () => {
    const { proposal } = proposeReschedule({
      now: NOW,
      tasks: baseTasks,
      events,
      sessions: plan,
      preferences: PREFS,
      changes: [{ kind: "task_added", task: task("new", { dueDate: "2026-12-22", estimatedMinutes: 600 }) }],
    });
    expect(proposal.creates.some((c) => c.taskId === "new")).toBe(true);
    expect(proposal.impact.deadlinesAtRisk.map((d) => d.taskId)).toContain("new");
    expect(proposal.explanation.map((m) => m.key)).toEqual(
      expect.arrayContaining(["reschedule.explanation.newTask", "reschedule.summary", "reschedule.explanation.deadlinesAtRisk"]),
    );
  });

  it("new event: overlapping session moves away", () => {
    const target = plan[0]!;
    const { proposal } = proposeReschedule({
      now: NOW,
      tasks: baseTasks,
      events,
      sessions: plan,
      preferences: PREFS,
      changes: [{ kind: "event_added", event: { id: "dentist", type: "personal_appointment", start: target.start, end: target.end } }],
    });
    expect(proposal.moves.map((m) => m.sessionId)).toContain(target.id);
  });

  it("apply + invert round-trips; fixed sessions are never touched", () => {
    const locked = session("lock", "a", "2026-12-22", "15:00", "15:30", { locked: true });
    const sessions = [...plan, locked];
    const { proposal } = proposeReschedule({
      now: NOW,
      tasks: baseTasks,
      events,
      sessions,
      preferences: PREFS,
      changes: [{ kind: "task_added", task: task("c", { dueDate: "2026-12-22", estimatedMinutes: 60, difficulty: 5 }) }],
    });
    const applied = applyProposal(sessions, proposal);
    expect(applied.find((s) => s.id === "lock")).toEqual(locked);
    const undone = applyProposal(applied, invertProposal(proposal));
    const norm = (l: EngineStudySession[]) => l.map((s) => [s.id, s.start.toISOString(), s.end.toISOString()]).sort();
    expect(norm(undone)).toEqual(norm(sessions));
    // a tampered proposal that tries to move a fixed session is ignored
    const tampered = applyProposal(sessions, { moves: [{ sessionId: "lock", taskId: "a", from: locked, to: { start: at("2026-12-22", "16:00"), end: at("2026-12-22", "16:30") } }], creates: [], removals: [{ sessionId: "lock", taskId: "a", start: locked.start, end: locked.end, kind: "work" }] });
    expect(tampered.find((s) => s.id === "lock")).toEqual(locked);
    expect(fmt(locked.start)).toBe("2026-12-22 15:00");
  });
});
