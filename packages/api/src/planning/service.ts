/**
 * Planning services behind /api/v1/planning/*. Pure engine calls on loaded state, plus the
 * persistence rules: proposals are stored as study_plan_versions drafts, applying them only ever
 * touches flexible planner sessions (never fixed sessions, lessons or external events).
 */
import type { StudySessionRow, SylloClient, Json } from "@syllo/database";
import { unwrap } from "@syllo/database";
import {
  buildBackpack,
  buildDailySummary,
  buildRecoveryPlan,
  computeAvailability,
  computePriorities,
  explainPriority,
  forecastWorkload,
  isFixedSession,
  nextPriorityChangeAt,
  proposeReschedule,
  recommendForFreeTime,
  shouldRecalculate,
  type EngineStudySession,
  type PriorityResult,
  type RescheduleChange,
  type ScheduleProposal,
  type ScheduleResult,
} from "@syllo/planning-engine";
import { addDaysLocal, todayIn } from "@syllo/utils";
import { ApiError } from "../errors";
import { loadPlanningState, type PlanningState } from "./state";

export const PROPOSAL_TRIGGERS = ["manual", "missed_session", "overran", "new_task", "completed_early", "recovery", "assistant"] as const;
export type ProposalTrigger = (typeof PROPOSAL_TRIGGERS)[number];

// ── priorities ──────────────────────────────────────────────────────────────

export function prioritiesFor(state: PlanningState): PriorityResult[] {
  const availability = computeAvailability({
    from: state.today,
    to: addDaysLocal(state.today, 30),
    preferences: state.preferences,
    events: state.events,
    now: state.now,
  });
  return computePriorities(state.tasks, { now: state.now, timezone: state.timezone }, { availability });
}

/** Recomputes and persists priority fields for open tasks; only changed rows are written. */
export async function recalculatePriorities(db: SylloClient, userId: string, now = new Date()): Promise<{ updated: number; total: number; nextChangeAt: string | null }> {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 30 });
  const results = prioritiesFor(state);
  const rowById = new Map(state.taskRows.map((t) => [t.id, t] as const));
  let updated = 0;
  for (const r of results) {
    const row = rowById.get(r.taskId);
    if (!row) continue;
    const prevScore = row.priority_score === null ? null : Number(row.priority_score);
    const changed =
      row.priority_level !== r.level || prevScore === null || Math.abs(prevScore - r.score) >= 1 || !row.priority_explanation;
    if (!changed) continue;
    const explanation = explainPriority(r);
    const { error } = await db
      .from("tasks")
      .update({
        priority_level: r.level,
        priority_score: Math.round(r.score * 10) / 10,
        priority_explanation: { ...explanation, reasons: r.reasons, isOverdue: r.isOverdue, fits: r.fitsInAvailableTime } as unknown as Json,
        priority_computed_at: now.toISOString(),
      })
      .eq("id", r.taskId)
      .eq("user_id", userId);
    if (!error) updated++;
  }
  // Earliest instant a level changes only because time passes (e.g. a deadline is crossed):
  // clients and the cron schedule the next recalculation for then, so stored levels never go stale.
  let next: number | null = null;
  for (const task of state.tasks) {
    const at = nextPriorityChangeAt(task, { now, timezone: state.timezone });
    if (at && (next === null || at.getTime() < next)) next = at.getTime();
  }
  return { updated, total: results.length, nextChangeAt: next === null ? null : new Date(next).toISOString() };
}

export { shouldRecalculate };

// ── today ───────────────────────────────────────────────────────────────────

export async function todayPlan(db: SylloClient, userId: string, now = new Date()) {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 7 });
  const priorities = prioritiesFor(state);
  const summary = buildDailySummary({ now, tasks: state.tasks, sessions: state.sessions, events: state.events, preferences: state.preferences, priorities });
  const nextLesson =
    state.events
      .filter((e) => e.type === "school_lesson" && e.end.getTime() > now.getTime() && todayIn(state.timezone, e.start) === state.today)
      .sort((a, b) => a.start.getTime() - b.start.getTime())[0] ?? null;
  return {
    date: summary.date,
    summary,
    recommendation: summary.recommendation,
    prediction: summary.prediction,
    topPriorities: priorities.slice(0, 5).map((p) => ({ taskId: p.taskId, level: p.level, score: p.score, reasons: p.reasons.slice(0, 3) })),
    nextLesson: nextLesson ? { id: nextLesson.id, subjectId: nextLesson.subjectId ?? null, start: nextLesson.start.toISOString(), end: nextLesson.end.toISOString() } : null,
  };
}

// ── proposals ───────────────────────────────────────────────────────────────

export interface SerializedProposal {
  moves: Array<{ sessionId: string; taskId: string | null; from: { start: string; end: string }; to: { start: string; end: string } }>;
  creates: Array<{ sessionId: string; taskId: string | null; start: string; end: string; kind: "work" | "revision" }>;
  removals: Array<{ sessionId: string; taskId: string | null; start: string; end: string; kind: "work" | "revision" }>;
  unchanged: string[];
  conflicts: unknown[];
  explanation: Array<{ key: string; params: Record<string, string | number> }>;
  impact: { deadlinesAtRisk: Array<{ taskId: string; shortfallMinutes: number; deadline: string | null }>; minutesMoved: number };
  unschedulable: Array<{ taskId: string; shortfallMinutes: number; reason: { key: string; params: Record<string, string | number> } }>;
  isEmpty: boolean;
}

export function serializeProposal(p: ScheduleProposal, schedule?: ScheduleResult): SerializedProposal {
  const iso = (d: Date) => d.toISOString();
  return {
    moves: p.moves.map((m) => ({ sessionId: m.sessionId, taskId: m.taskId, from: { start: iso(m.from.start), end: iso(m.from.end) }, to: { start: iso(m.to.start), end: iso(m.to.end) } })),
    creates: p.creates.map((c) => ({ sessionId: c.sessionId, taskId: c.taskId, start: iso(c.start), end: iso(c.end), kind: c.kind })),
    removals: p.removals.map((c) => ({ sessionId: c.sessionId, taskId: c.taskId, start: iso(c.start), end: iso(c.end), kind: c.kind })),
    unchanged: p.unchanged,
    conflicts: JSON.parse(JSON.stringify(p.conflicts)) as unknown[],
    explanation: p.explanation,
    impact: { deadlinesAtRisk: p.impact.deadlinesAtRisk.map((d) => ({ ...d, deadline: d.deadline ? iso(d.deadline) : null })), minutesMoved: p.impact.minutesMoved },
    unschedulable: (schedule?.unschedulable ?? []).map((u) => ({ taskId: u.taskId, shortfallMinutes: u.shortfallMinutes, reason: u.reason })),
    isEmpty: p.isEmpty,
  };
}

function changesForTrigger(trigger: ProposalTrigger, state: PlanningState): RescheduleChange[] {
  const now = state.now.getTime();
  const changes: RescheduleChange[] = [];
  if (trigger === "missed_session") {
    for (const s of state.sessionRows) if (s.status === "planned" && Date.parse(s.ends_at) < now) changes.push({ kind: "missed_session", sessionId: s.id });
  } else if (trigger === "overran") {
    for (const s of state.sessionRows) {
      if (s.status === "in_progress" && Date.parse(s.ends_at) < now) {
        changes.push({ kind: "session_overran", sessionId: s.id, extraMinutes: Math.round((now - Date.parse(s.ends_at)) / 60_000), completed: false });
      }
    }
  } else if (trigger === "completed_early") {
    const futureByTask = new Set(state.sessionRows.filter((s) => s.status === "planned" && Date.parse(s.starts_at) > now && s.task_id).map((s) => s.task_id!));
    for (const t of state.taskRows) if (t.status === "completed" && futureByTask.has(t.id)) changes.push({ kind: "task_completed", taskId: t.id });
  }
  return changes;
}

async function ensurePlanId(db: SylloClient, userId: string): Promise<string> {
  // The planner's own plan row; "Syllo" is the title it had before the rebrand.
  const existing = await db.from("study_plans").select("id").eq("user_id", userId).in("title", ["Zerrlo", "Syllo"]).limit(1).maybeSingle();
  if (existing.data?.id) return existing.data.id;
  const created = unwrap(await db.from("study_plans").insert({ title: "Zerrlo", status: "active" }).select("id").single(), "planning.plan");
  return created.id;
}

async function storeProposal(db: SylloClient, userId: string, trigger: ProposalTrigger, proposal: SerializedProposal, snapshot: Record<string, unknown>) {
  const planId = await ensurePlanId(db, userId);
  const last = await db.from("study_plan_versions").select("version_number").eq("plan_id", planId).order("version_number", { ascending: false }).limit(1).maybeSingle();
  const version = unwrap(
    await db
      .from("study_plan_versions")
      .insert({
        plan_id: planId,
        version_number: (last.data?.version_number ?? 0) + 1,
        generated_by: trigger === "assistant" ? "ai" : "manual",
        engine_version: "planning-engine@1",
        input_snapshot: { trigger, ...snapshot } as unknown as Json,
        proposal: proposal as unknown as Json,
        explanation: proposal.explanation as unknown as Json,
      })
      .select("*")
      .single(),
    "planning.storeProposal",
  );
  return version;
}

export async function createProposal(db: SylloClient, userId: string, input: { trigger: ProposalTrigger; horizonDays?: number; maxHorizonDays?: number }, now = new Date()) {
  // Free plans schedule a week ahead; Pro (scheduling.advanced) up to four weeks.
  const max = Math.min(28, input.maxHorizonDays ?? 28);
  const horizonDays = Math.min(Math.max(input.horizonDays ?? Math.min(14, max), 1), max);
  const state = await loadPlanningState(db, userId, { now, horizonDays, lookbackDays: 2 });
  const out = proposeReschedule({ now, tasks: state.tasks, events: state.events, sessions: state.sessions, preferences: state.preferences, horizonDays, changes: changesForTrigger(input.trigger, state) });
  const proposal = serializeProposal(out.proposal, out.schedule);
  const version = await storeProposal(db, userId, input.trigger, proposal, { horizonDays, sessionIds: state.sessionRows.map((s) => s.id) });
  return { proposalId: version.id, proposal };
}

export async function createRecoveryProposal(db: SylloClient, userId: string, now = new Date()) {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 7 });
  const plan = buildRecoveryPlan({ now, tasks: state.tasks, events: state.events, sessions: state.sessions, preferences: state.preferences, horizonDays: 7 });
  const current = state.sessions.filter((s) => !isFixedSession(s) && s.status === "planned" && s.start.getTime() >= now.getTime());
  const byId = new Map(plan.schedule.sessions.map((s) => [s.id, s] as const));
  const proposal: ScheduleProposal = {
    moves: current
      .filter((c) => byId.has(c.id) && (byId.get(c.id)!.start.getTime() !== c.start.getTime() || byId.get(c.id)!.end.getTime() !== c.end.getTime()))
      .map((c) => ({ sessionId: c.id, taskId: c.taskId, from: { start: c.start, end: c.end }, to: { start: byId.get(c.id)!.start, end: byId.get(c.id)!.end } })),
    creates: plan.schedule.sessions.filter((s) => s.isNew && !s.fixed).map((s) => ({ sessionId: s.id, taskId: s.taskId, start: s.start, end: s.end, kind: s.kind })),
    removals: current.filter((c) => plan.schedule.removedSessionIds.includes(c.id)).map((c) => ({ sessionId: c.id, taskId: c.taskId, start: c.start, end: c.end, kind: c.kind ?? "work" })),
    unchanged: [],
    conflicts: [],
    explanation: [plan.summary],
    impact: { deadlinesAtRisk: plan.schedule.unschedulable.map((u) => ({ taskId: u.taskId, shortfallMinutes: u.shortfallMinutes, deadline: u.deadline })), minutesMoved: 0 },
    isEmpty: false,
  };
  proposal.isEmpty = proposal.moves.length + proposal.creates.length + proposal.removals.length === 0;
  const serialized = serializeProposal(proposal, plan.schedule);
  const version = await storeProposal(db, userId, "recovery", serialized, { horizonDays: 7 });
  return {
    proposalId: version.id,
    proposal: serialized,
    triage: plan.triage,
    needsClarification: plan.needsClarification,
    summary: plan.summary,
    overdueCount: plan.overdueCount,
    upcomingCount: plan.upcomingCount,
    totalMinutes: plan.totalMinutes,
  };
}

export async function getProposal(db: SylloClient, userId: string, id: string) {
  const res = await db.from("study_plan_versions").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (res.error || !res.data) throw new ApiError("not_found", "Proposal not found.");
  const snapshot = (res.data.input_snapshot ?? {}) as { trigger?: string; applied?: AppliedOps; undoneAt?: string };
  return {
    proposalId: res.data.id,
    proposal: res.data.proposal as unknown as SerializedProposal,
    trigger: snapshot.trigger ?? "manual",
    acceptedAt: res.data.accepted_at,
    undoneAt: snapshot.undoneAt ?? null,
    createdAt: res.data.created_at,
    row: res.data,
  };
}

interface AppliedOps {
  moved: Array<{ id: string; from: { start: string; end: string }; to: { start: string; end: string } }>;
  created: string[];
  removed: string[];
  skipped: Array<{ sessionId: string; reason: "fixed" | "missing" | "changed" }>;
}

/** Sessions the planner may change: unlocked, flexible, planned, in the future. */
export function isMovableRow(s: Pick<StudySessionRow, "is_locked" | "is_flexible" | "status" | "starts_at" | "deleted_at">, now: Date): boolean {
  return !s.is_locked && s.is_flexible && s.status === "planned" && !s.deleted_at && Date.parse(s.starts_at) >= now.getTime();
}

export async function applyProposalById(db: SylloClient, userId: string, id: string, selection: readonly string[] | null, now = new Date()) {
  const p = await getProposal(db, userId, id);
  if (p.acceptedAt) throw new ApiError("conflict", "This proposal was already applied.");
  const pick = (sessionId: string) => !selection || selection.includes(sessionId);
  const sessionsRes = await db.from("study_sessions").select("*").eq("user_id", userId).is("deleted_at", null);
  const rows = new Map(((sessionsRes.data ?? []) as StudySessionRow[]).map((s) => [s.id, s] as const));
  const taskIds = [...new Set(p.proposal.creates.map((c) => c.taskId).filter((t): t is string => Boolean(t)))];
  const tasks = taskIds.length
    ? new Map(((await db.from("tasks").select("id, title, subject_id, user_id").in("id", taskIds).eq("user_id", userId)).data ?? []).map((t) => [t.id, t] as const))
    : new Map();
  const applied: AppliedOps = { moved: [], created: [], removed: [], skipped: [] };

  for (const m of p.proposal.moves.filter((x) => pick(x.sessionId))) {
    const row = rows.get(m.sessionId);
    if (!row) applied.skipped.push({ sessionId: m.sessionId, reason: "missing" });
    else if (!isMovableRow(row, now)) applied.skipped.push({ sessionId: m.sessionId, reason: "fixed" });
    else {
      const { error } = await db.from("study_sessions").update({ starts_at: m.to.start, ends_at: m.to.end, plan_version_id: p.proposalId }).eq("id", row.id).eq("user_id", userId).eq("is_locked", false);
      if (!error) applied.moved.push({ id: row.id, from: { start: row.starts_at, end: row.ends_at }, to: m.to });
    }
  }
  for (const r of p.proposal.removals.filter((x) => pick(x.sessionId))) {
    const row = rows.get(r.sessionId);
    if (!row) applied.skipped.push({ sessionId: r.sessionId, reason: "missing" });
    else if (!isMovableRow(row, now)) applied.skipped.push({ sessionId: r.sessionId, reason: "fixed" });
    else {
      const { error } = await db.from("study_sessions").update({ deleted_at: now.toISOString() }).eq("id", row.id).eq("user_id", userId).eq("is_locked", false);
      if (!error) applied.removed.push(row.id);
    }
  }
  const creates = p.proposal.creates.filter((c) => pick(c.sessionId) && Date.parse(c.start) >= now.getTime());
  if (creates.length) {
    const inserted = unwrap(
      await db
        .from("study_sessions")
        .insert(
          creates.map((c) => {
            const task = c.taskId ? tasks.get(c.taskId) : undefined;
            return {
              task_id: task ? c.taskId : null,
              subject_id: task?.subject_id ?? null,
              title: task?.title ?? null,
              starts_at: c.start,
              ends_at: c.end,
              planned_minutes: Math.max(1, Math.round((Date.parse(c.end) - Date.parse(c.start)) / 60_000)),
              status: "planned" as const,
              is_flexible: true,
              is_locked: false,
              plan_version_id: p.proposalId,
            };
          }),
        )
        .select("id"),
      "planning.apply.creates",
    );
    applied.created = inserted.map((r) => r.id);
  }
  const snapshot = { ...((p.row.input_snapshot as Record<string, unknown>) ?? {}), applied, selection };
  await db.from("study_plan_versions").update({ accepted_at: now.toISOString(), input_snapshot: snapshot as unknown as Json }).eq("id", p.proposalId).eq("user_id", userId);
  return { applied: { moved: applied.moved.length, created: applied.created.length, removed: applied.removed.length, skipped: applied.skipped } };
}

export async function undoProposalById(db: SylloClient, userId: string, id: string, now = new Date()) {
  const p = await getProposal(db, userId, id);
  const snapshot = (p.row.input_snapshot ?? {}) as { applied?: AppliedOps; undoneAt?: string };
  if (!p.acceptedAt || !snapshot.applied) throw new ApiError("conflict", "This proposal has not been applied.");
  if (snapshot.undoneAt) throw new ApiError("conflict", "This proposal was already undone.");
  const ops = snapshot.applied;
  let restored = 0;
  const skipped: string[] = [];
  const res = await db.from("study_sessions").select("*").eq("user_id", userId);
  const rows = new Map(((res.data ?? []) as StudySessionRow[]).map((s) => [s.id, s] as const));
  for (const m of ops.moved) {
    const row = rows.get(m.id);
    // Only revert sessions still exactly where we put them and still flexible.
    if (!row || row.is_locked || row.deleted_at || row.status !== "planned" || Date.parse(row.starts_at) !== Date.parse(m.to.start)) {
      skipped.push(m.id);
      continue;
    }
    await db.from("study_sessions").update({ starts_at: m.from.start, ends_at: m.from.end }).eq("id", m.id).eq("user_id", userId);
    restored++;
  }
  for (const cid of ops.created) {
    const row = rows.get(cid);
    if (!row || row.is_locked || row.status !== "planned") {
      skipped.push(cid);
      continue;
    }
    await db.from("study_sessions").update({ deleted_at: now.toISOString() }).eq("id", cid).eq("user_id", userId);
    restored++;
  }
  for (const rid of ops.removed) {
    await db.from("study_sessions").update({ deleted_at: null }).eq("id", rid).eq("user_id", userId);
    restored++;
  }
  await db
    .from("study_plan_versions")
    .update({ superseded_at: now.toISOString(), input_snapshot: { ...(p.row.input_snapshot as Record<string, unknown>), undoneAt: now.toISOString() } as unknown as Json })
    .eq("id", p.proposalId)
    .eq("user_id", userId);
  return { restored, skipped };
}

// ── workload, free time, backpack ──────────────────────────────────────────

export async function workload(db: SylloClient, userId: string, range: { from?: string; to?: string }, now = new Date()) {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 28 });
  const from = range.from ?? state.today;
  const to = range.to ?? addDaysLocal(from, 13);
  const days = Math.min(42, Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1));
  const forecast = forecastWorkload({
    now,
    tasks: state.tasks,
    events: state.events,
    sessions: state.sessions.map((s) => ({ id: s.id, taskId: s.taskId, start: s.start, end: s.end, locked: s.locked, source: s.source, status: s.status, fixed: isFixedSession(s) })),
    preferences: state.preferences,
    days,
  });
  return { ...forecast, days: forecast.days.filter((d) => d.date >= from && d.date <= to) };
}

export async function freeTime(db: SylloClient, userId: string, minutes: number, now = new Date()) {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 14 });
  const priorities = prioritiesFor(state);
  return { minutes, recommendations: recommendForFreeTime({ freeMinutes: minutes, tasks: state.tasks, now, timezone: state.timezone, priorities, maxRecommendations: 3 }) };
}

export async function backpack(db: SylloClient, userId: string, date: string | null, now = new Date()) {
  const state = await loadPlanningState(db, userId, { now, horizonDays: 8 });
  const day = date ?? addDaysLocal(state.today, 1);
  const subjectName = new Map(state.subjects.map((s) => [s.id, s.name] as const));
  const lessons = state.events
    .filter((e) => e.type === "school_lesson" && e.subjectId && todayIn(state.timezone, e.start) === day)
    .map((e) => ({ subjectId: e.subjectId!, subjectName: subjectName.get(e.subjectId!) ?? null, date: day }));
  const tasks = state.taskRows
    .filter((t) => t.due_date === day && t.status !== "completed")
    .map((t) => ({ id: t.id, subjectId: t.subject_id, text: [t.title, t.description, t.original_instructions].filter(Boolean).join(" ") }));
  return { date: day, items: buildBackpack({ date: day, lessons, tasks, includeSubjectMaterials: true }) };
}

export type { EngineStudySession };
