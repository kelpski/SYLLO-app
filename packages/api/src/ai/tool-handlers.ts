/**
 * Database-backed implementation of the assistant's ToolHandlers (@syllo/ai).
 *
 * - Uses the student's RLS-scoped client, AND filters every query by `user_id = ctx.userId`
 *   (defence in depth: a leaked id can never touch another student's rows).
 * - Mutations compute their preview without writing, and re-verify ownership in `execute`.
 * - Every executed mutation returns an undo payload.
 */
import type { MutatingToolName, ToolContext, ToolHandlers, ToolImpact, ToolInput, PreviewChange, AiProvider } from "@syllo/ai";
import { generateFlashcards as aiFlashcards, generateQuiz as aiQuiz } from "@syllo/ai";
import type { SylloClient, TaskRow, TaskUpdate, Json } from "@syllo/database";
import { createTask, unwrap } from "@syllo/database";
import { computeAvailability } from "@syllo/planning-engine";
import { ASSESSMENT_TASK_TYPES } from "@syllo/types";
import { addDaysLocal, localDateTimeToInstant, startOfLocalDayInstant, todayIn } from "@syllo/utils";
import { applyProposalById, createProposal, getProposal, undoProposalById } from "../planning/service";
import { calendarEventToEngine, expandRecurringToEngine, lessonsToEngine, loadPlanningState } from "../planning/state";
import { notFound, ToolHandlerError } from "./errors";
import { getEntitlements } from "../billing/entitlements";
import { PLAN_HORIZONS } from "../billing/plans";

export interface ToolHandlerDeps {
  /** RLS-scoped client of the student. */
  db: SylloClient;
  /** Service-role client for server-only tables (notifications); null when not configured. */
  admin: SylloClient | null;
  /** AI provider for generation tools; null when AI is not configured. */
  provider: AiProvider | null;
}

const impact = (p: Partial<ToolImpact> = {}): ToolImpact => ({
  affectedItems: 0,
  deletions: 0,
  deadlineChanges: 0,
  externalCalendarWrites: 0,
  protectedCommitments: 0,
  ...p,
});

const msg = (key: string, params?: Record<string, string | number>) => (params ? { key, params } : { key });

async function ownedTasks(db: SylloClient, userId: string, ids: readonly string[]): Promise<TaskRow[]> {
  const unique = [...new Set(ids)];
  const rows = unwrap(await db.from("tasks").select("*").in("id", unique).eq("user_id", userId).is("deleted_at", null), "tools.tasks") as TaskRow[];
  if (rows.length !== unique.length || rows.some((r) => r.user_id !== userId)) throw notFound();
  return rows;
}

async function ownedSubject(db: SylloClient, userId: string, id: string | undefined) {
  if (!id) return null;
  const row = (await db.from("subjects").select("id, name, user_id").eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle()).data;
  if (!row || row.user_id !== userId) throw notFound();
  return row;
}

function compactTask(t: TaskRow, subjectName?: string | null) {
  return {
    id: t.id,
    title: t.title,
    subject: subjectName ?? null,
    subjectId: t.subject_id,
    type: t.task_type,
    status: t.status,
    dueDate: t.due_date,
    dueTime: t.due_time?.slice(0, 5) ?? null,
    priority: t.manual_priority ?? t.priority_level,
    progressPercent: t.progress_percent,
    estimatedMinutes: t.estimated_minutes,
  };
}

const TASK_FIELD_MAP = {
  title: "title",
  taskType: "task_type",
  subjectId: "subject_id",
  dueDate: "due_date",
  dueTime: "due_time",
  estimatedMinutes: "estimated_minutes",
  status: "status",
  manualPriority: "manual_priority",
  notes: "notes",
} as const;

export function createToolHandlers(deps: ToolHandlerDeps): ToolHandlers {
  const { db: entDb } = deps;
  /** Plan-dependent planner horizon (Free: a week; Pro: four weeks). */
  const horizonFor = async (ctx: ToolContext) => ((await getEntitlements(entDb, ctx.userId, ctx.now)).keys.includes("scheduling.advanced") ? PLAN_HORIZONS.schedulingDays.pro : PLAN_HORIZONS.schedulingDays.free);
  /** Pro-only tools fail with a message the assistant relays (never silently). */
  const requirePro = async (ctx: ToolContext, key: "practice_tests" | "flashcards.advanced") => {
    if (!(await getEntitlements(entDb, ctx.userId, ctx.now)).keys.includes(key)) throw new ToolHandlerError("billing.proRequired");
  };
  const { db } = deps;

  const subjectNames = async (userId: string) =>
    new Map(((await db.from("subjects").select("id, name").eq("user_id", userId)).data ?? []).map((s) => [s.id, s.name] as const));

  const handlers: ToolHandlers = {
    // ── queries ───────────────────────────────────────────────────────────
    async getTasks(input: ToolInput<"getTasks">, ctx: ToolContext) {
      const today = todayIn(ctx.timezone, ctx.now);
      let q = db.from("tasks").select("*").eq("user_id", ctx.userId).is("deleted_at", null);
      const statuses = input.status?.filter((s) => s !== "overdue") ?? [];
      const wantsOverdue = input.status?.includes("overdue") ?? false;
      if (statuses.length && !wantsOverdue) q = q.in("status", statuses);
      else if (!input.status?.length || wantsOverdue) q = q.in("status", ["todo", "in_progress", ...statuses.filter((s) => s === "completed")]);
      if (input.subjectId) q = q.eq("subject_id", input.subjectId);
      if (input.taskTypes?.length) q = q.in("task_type", input.taskTypes);
      if (input.dueFrom) q = q.gte("due_date", input.dueFrom);
      if (input.dueTo) q = q.lte("due_date", input.dueTo);
      if (input.search) q = q.ilike("title", `%${input.search.replace(/[%_]/g, "")}%`);
      let rows = unwrap(await q.order("due_date", { ascending: true, nullsFirst: false }).limit(Math.min(50, input.limit * 2)), "tools.getTasks") as TaskRow[];
      if (wantsOverdue && statuses.length === 0) rows = rows.filter((t) => t.due_date !== null && t.due_date < today);
      const names = await subjectNames(ctx.userId);
      return { today, tasks: rows.slice(0, input.limit).map((t) => compactTask(t, t.subject_id ? names.get(t.subject_id) : null)) };
    },

    async getTaskDetails(input: ToolInput<"getTaskDetails">, ctx: ToolContext) {
      const [task] = await ownedTasks(db, ctx.userId, [input.taskId]);
      const [subtasks, sessions, names] = await Promise.all([
        db.from("task_subtasks").select("id, title, is_completed, estimated_minutes").eq("task_id", task!.id).eq("user_id", ctx.userId).order("sort_order"),
        db.from("study_sessions").select("id, starts_at, ends_at, status").eq("task_id", task!.id).eq("user_id", ctx.userId).is("deleted_at", null).order("starts_at"),
        subjectNames(ctx.userId),
      ]);
      return {
        ...compactTask(task!, task!.subject_id ? names.get(task!.subject_id) : null),
        description: task!.description,
        originalInstructions: task!.original_instructions,
        notes: task!.notes,
        subtasks: subtasks.data ?? [],
        studySessions: sessions.data ?? [],
      };
    },

    async getCalendar(input: ToolInput<"getCalendar">, ctx: ToolContext) {
      const tz = ctx.timezone;
      const from = startOfLocalDayInstant(input.from, tz);
      const to = startOfLocalDayInstant(addDaysLocal(input.to, 1), tz);
      const [events, recurring, lessons, sessions, tasks, names] = await Promise.all([
        db.from("calendar_events").select("*").eq("user_id", ctx.userId).is("deleted_at", null).eq("all_day", false).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
        db.from("recurring_events").select("*").eq("user_id", ctx.userId),
        db.from("school_lessons").select("*").eq("user_id", ctx.userId),
        db.from("study_sessions").select("*").eq("user_id", ctx.userId).is("deleted_at", null).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString()),
        db.from("tasks").select("*").eq("user_id", ctx.userId).is("deleted_at", null).in("status", ["todo", "in_progress"]).gte("due_date", input.from).lte("due_date", input.to),
        subjectNames(ctx.userId),
      ]);
      const engineEvents = [
        ...(events.data ?? []).map((e) => calendarEventToEngine(e, tz)).filter((e) => e !== null),
        ...(recurring.data ?? []).flatMap((r) => expandRecurringToEngine(r, from, to, tz)),
        ...lessonsToEngine(lessons.data ?? [], input.from, input.to, tz),
      ];
      const titleById = new Map([...(events.data ?? []).map((e) => [e.id, e.title] as const), ...(recurring.data ?? []).map((r) => [r.id, r.title] as const)]);
      return {
        items: [
          ...engineEvents.map((e) => ({
            kind: e.type === "school_lesson" ? "lesson" : "event",
            type: e.type,
            title: e.type === "school_lesson" ? (e.subjectId ? names.get(e.subjectId) ?? "" : "") : titleById.get(e.id.split(":")[0]!) ?? "",
            start: e.start.toISOString(),
            end: e.end.toISOString(),
            protected: e.isProtected === true,
          })),
          ...(sessions.data ?? []).map((s) => ({ kind: "study_session", id: s.id, taskId: s.task_id, title: s.title ?? "", start: s.starts_at, end: s.ends_at, status: s.status })),
          ...(tasks.data ?? []).map((t) => ({ kind: "deadline", taskId: t.id, title: t.title, date: t.due_date, time: t.due_time?.slice(0, 5) ?? null })),
        ].sort((a, b) => String("start" in a ? a.start : a.date).localeCompare(String("start" in b ? b.start : b.date))),
      };
    },

    async getAvailableTime(input: ToolInput<"getAvailableTime">, ctx: ToolContext) {
      const state = await loadPlanningState(db, ctx.userId, { now: ctx.now, horizonDays: 31 });
      const days = computeAvailability({ from: input.from, to: input.to, preferences: state.preferences, events: state.events, now: ctx.now });
      return {
        days: days.map((d) => ({
          date: d.date,
          status: d.status,
          freeMinutes: d.freeMinutes,
          windows: d.windows
            .filter((w) => (w.end.getTime() - w.start.getTime()) / 60_000 >= input.minBlockMinutes)
            .map((w) => ({ start: w.start.toISOString(), end: w.end.toISOString() })),
        })),
      };
    },

    async getUpcomingAssessments(input: ToolInput<"getUpcomingAssessments">, ctx: ToolContext) {
      const today = todayIn(ctx.timezone, ctx.now);
      let q = db
        .from("tasks")
        .select("*")
        .eq("user_id", ctx.userId)
        .is("deleted_at", null)
        .in("status", ["todo", "in_progress"])
        .in("task_type", [...ASSESSMENT_TASK_TYPES])
        .gte("due_date", today)
        .lte("due_date", addDaysLocal(today, input.withinDays));
      if (input.subjectId) q = q.eq("subject_id", input.subjectId);
      const rows = unwrap(await q.order("due_date"), "tools.assessments") as TaskRow[];
      const ids = rows.map((r) => r.id);
      const sessions = ids.length ? ((await db.from("study_sessions").select("task_id, status, planned_minutes").in("task_id", ids).eq("user_id", ctx.userId).is("deleted_at", null)).data ?? []) : [];
      const names = await subjectNames(ctx.userId);
      return {
        assessments: rows.map((r) => ({
          ...compactTask(r, r.subject_id ? names.get(r.subject_id) : null),
          plannedSessions: sessions.filter((s) => s.task_id === r.id && s.status === "planned").length,
          completedSessions: sessions.filter((s) => s.task_id === r.id && s.status === "completed").length,
        })),
      };
    },

    async generateStudyPlan(_input: ToolInput<"generateStudyPlan">, ctx: ToolContext) {
      const { proposalId, proposal } = await createProposal(db, ctx.userId, { trigger: "assistant", horizonDays: 14, maxHorizonDays: await horizonFor(ctx) }, ctx.now);
      return { previewId: proposalId, creates: proposal.creates.length, moves: proposal.moves.length, removals: proposal.removals.length, unschedulable: proposal.unschedulable, explanation: proposal.explanation };
    },

    async previewScheduleChanges(input: ToolInput<"previewScheduleChanges">, ctx: ToolContext) {
      const trigger = input.reason === "missed_session" ? "missed_session" : "assistant";
      const { proposalId, proposal } = await createProposal(db, ctx.userId, { trigger, horizonDays: 14, maxHorizonDays: await horizonFor(ctx) }, ctx.now);
      return { previewId: proposalId, creates: proposal.creates.length, moves: proposal.moves.length, removals: proposal.removals.length, unschedulable: proposal.unschedulable, explanation: proposal.explanation };
    },

    async getSubjectProgress(input: ToolInput<"getSubjectProgress">, ctx: ToolContext) {
      let sq = db.from("subjects").select("id, name").eq("user_id", ctx.userId).is("deleted_at", null);
      if (input.subjectId) sq = sq.eq("id", input.subjectId);
      const subjects = unwrap(await sq, "tools.subjects");
      const [tasks, grades] = await Promise.all([
        db.from("tasks").select("subject_id, status, due_date").eq("user_id", ctx.userId).is("deleted_at", null),
        db.from("grades").select("subject_id, value, grading_system, is_predicted").eq("user_id", ctx.userId),
      ]);
      return {
        subjects: subjects.map((s) => {
          const t = (tasks.data ?? []).filter((x) => x.subject_id === s.id);
          const g = (grades.data ?? []).filter((x) => x.subject_id === s.id && !x.is_predicted && x.value !== null && x.grading_system === "lv_10");
          const done = t.filter((x) => x.status === "completed").length;
          return {
            id: s.id,
            name: s.name,
            openTasks: t.filter((x) => x.status === "todo" || x.status === "in_progress").length,
            completedTasks: done,
            completionRate: t.length ? Math.round((done / t.length) * 100) : null,
            averageGrade: g.length ? Math.round((g.reduce((a, b) => a + Number(b.value), 0) / g.length) * 10) / 10 : null,
            gradeCount: g.length,
          };
        }),
      };
    },

    async searchStudyMaterials(input: ToolInput<"searchStudyMaterials">, ctx: ToolContext) {
      const res = await db
        .from("document_chunks")
        .select("document_id, page_number, content")
        .eq("user_id", ctx.userId)
        .textSearch("search_vector", input.query, { type: "websearch", config: "simple" })
        .limit(input.limit);
      const chunks = res.data ?? [];
      const docIds = [...new Set(chunks.map((c) => c.document_id))];
      const docs = docIds.length ? ((await db.from("documents").select("id, title, subject_id").in("id", docIds).eq("user_id", ctx.userId)).data ?? []) : [];
      const filtered = input.subjectId ? chunks.filter((c) => docs.find((d) => d.id === c.document_id)?.subject_id === input.subjectId) : chunks;
      return {
        results: filtered.map((c) => ({ documentId: c.document_id, document: docs.find((d) => d.id === c.document_id)?.title ?? "", page: c.page_number, excerpt: c.content.slice(0, 1200) })),
      };
    },

    async getStudyStatistics(input: ToolInput<"getStudyStatistics">, ctx: ToolContext) {
      const days = input.period === "week" ? 7 : input.period === "month" ? 30 : 120;
      const since = new Date(ctx.now.getTime() - days * 86_400_000).toISOString();
      const [sessions, tasks] = await Promise.all([
        db.from("study_sessions").select("status, planned_minutes, actual_minutes, starts_at").eq("user_id", ctx.userId).gte("starts_at", since).lte("starts_at", ctx.now.toISOString()),
        db.from("tasks").select("status, completed_at").eq("user_id", ctx.userId).gte("completed_at", since),
      ]);
      const s = sessions.data ?? [];
      const completed = s.filter((x) => x.status === "completed");
      const missed = s.filter((x) => x.status === "missed" || x.status === "skipped");
      return {
        period: input.period,
        studyMinutes: completed.reduce((a, x) => a + (x.actual_minutes ?? x.planned_minutes), 0),
        completedSessions: completed.length,
        missedSessions: missed.length,
        sessionCompletionRate: completed.length + missed.length ? Math.round((completed.length / (completed.length + missed.length)) * 100) : null,
        tasksCompleted: (tasks.data ?? []).filter((t) => t.status === "completed").length,
      };
    },

    // ── mutations ─────────────────────────────────────────────────────────
    createTask: {
      async preview(input, ctx) {
        const subject = await ownedSubject(db, ctx.userId, input.subjectId);
        return {
          summary: msg("ai.preview.createTask", { title: input.title }),
          changes: [{ kind: "create", entity: "task", entityId: null, label: input.title, after: { ...input, subject: subject?.name ?? input.subjectName ?? null } }],
          impact: impact({ affectedItems: 1 }),
        };
      },
      async execute(input, ctx) {
        let subjectId = (await ownedSubject(db, ctx.userId, input.subjectId))?.id ?? null;
        if (!subjectId && input.subjectName) {
          const match = (await db.from("subjects").select("id, name").eq("user_id", ctx.userId).is("deleted_at", null)).data?.find(
            (s) => s.name.toLocaleLowerCase("lv") === input.subjectName!.toLocaleLowerCase("lv"),
          );
          subjectId = match?.id ?? null;
        }
        const description = [input.description, input.textbookReferences?.length ? input.textbookReferences.join("; ") : null].filter(Boolean).join("\n") || null;
        const task = await createTask(db, {
          title: input.title,
          task_type: input.taskType,
          subject_id: subjectId,
          due_date: input.dueDate ?? null,
          due_time: input.dueDate && input.dueTime ? input.dueTime : null,
          estimated_minutes: input.estimatedMinutes ?? null,
          description,
          tags: input.topics ?? [],
          source: "ai_assistant",
        });
        if (input.subtasks?.length) {
          await db.from("task_subtasks").insert(input.subtasks.map((title, i) => ({ task_id: task.id, title, sort_order: i, origin: "ai" as const })));
        }
        return { data: { taskId: task.id, title: task.title }, summary: msg("ai.result.taskCreated", { title: task.title }), undo: { kind: "deleteTasks", data: { taskIds: [task.id] } } };
      },
    },

    updateTask: {
      async preview(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        if (input.changes.subjectId) await ownedSubject(db, ctx.userId, input.changes.subjectId);
        const changes: PreviewChange[] = rows.map((r) => ({
          kind: "update",
          entity: "task",
          entityId: r.id,
          label: r.title,
          before: Object.fromEntries(Object.keys(input.changes).map((k) => [k, r[TASK_FIELD_MAP[k as keyof typeof TASK_FIELD_MAP]] ?? null])),
          after: input.changes as Record<string, unknown>,
        }));
        const deadlineChanges = "dueDate" in input.changes || "dueTime" in input.changes ? rows.filter((r) => r.due_date !== (input.changes.dueDate ?? r.due_date) || "dueTime" in input.changes).length : 0;
        return { summary: msg("ai.preview.updateTasks", { count: rows.length }), changes, impact: impact({ affectedItems: rows.length, deadlineChanges }) };
      },
      async execute(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        const patch: TaskUpdate = {};
        for (const [k, v] of Object.entries(input.changes)) (patch as Record<string, unknown>)[TASK_FIELD_MAP[k as keyof typeof TASK_FIELD_MAP]] = v;
        if (patch.due_date === null) patch.due_time = null;
        const before = rows.map((r) => ({ id: r.id, values: Object.fromEntries(Object.keys(patch).map((k) => [k, (r as Record<string, unknown>)[k] ?? null])) }));
        for (const r of rows) {
          const { error } = await db.from("tasks").update(patch).eq("id", r.id).eq("user_id", ctx.userId);
          if (error) throw new ToolHandlerError("ai.tools.failed");
        }
        return { data: { updated: rows.length }, summary: msg("ai.result.tasksUpdated", { count: rows.length }), undo: { kind: "restoreTasks", data: { before } } };
      },
    },

    completeTask: {
      async preview(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        return {
          summary: msg("ai.preview.completeTasks", { count: rows.length }),
          changes: rows.map((r) => ({ kind: "complete", entity: "task", entityId: r.id, label: r.title, before: { status: r.status }, after: { status: "completed" } })),
          impact: impact({ affectedItems: rows.length }),
        };
      },
      async execute(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        for (const r of rows) await db.from("tasks").update({ status: "completed" }).eq("id", r.id).eq("user_id", ctx.userId);
        return {
          data: { completed: rows.length },
          summary: msg("ai.result.tasksCompleted", { count: rows.length }),
          undo: { kind: "restoreTasks", data: { before: rows.map((r) => ({ id: r.id, values: { status: r.status, progress_percent: r.progress_percent } })) } },
        };
      },
    },

    deleteTask: {
      async preview(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        return {
          summary: msg("ai.preview.deleteTasks", { count: rows.length }),
          changes: rows.map((r) => ({ kind: "delete", entity: "task", entityId: r.id, label: r.title })),
          impact: impact({ affectedItems: rows.length, deletions: rows.length }),
        };
      },
      async execute(input, ctx) {
        const rows = await ownedTasks(db, ctx.userId, input.taskIds);
        const at = ctx.now.toISOString();
        for (const r of rows) await db.from("tasks").update({ deleted_at: at }).eq("id", r.id).eq("user_id", ctx.userId);
        return { data: { deleted: rows.length }, summary: msg("ai.result.tasksDeleted", { count: rows.length }), undo: { kind: "restoreDeleted", data: { taskIds: rows.map((r) => r.id) } } };
      },
    },

    applyScheduleChanges: {
      async preview(input, ctx) {
        const p = await getProposal(db, ctx.userId, input.previewId).catch(() => {
          throw notFound();
        });
        if (p.acceptedAt) throw new ToolHandlerError("ai.tools.alreadyApplied");
        const changes: PreviewChange[] = [
          ...p.proposal.moves.map((m) => ({ kind: "move" as const, entity: "study_session" as const, entityId: m.sessionId, label: m.taskId ?? "", before: m.from, after: m.to })),
          ...p.proposal.creates.map((c) => ({ kind: "create" as const, entity: "study_session" as const, entityId: null, label: c.taskId ?? "", after: { start: c.start, end: c.end } })),
          ...p.proposal.removals.map((r) => ({ kind: "delete" as const, entity: "study_session" as const, entityId: r.sessionId, label: r.taskId ?? "", before: { start: r.start, end: r.end } })),
        ];
        return {
          summary: msg("ai.preview.applySchedule", { moves: p.proposal.moves.length, creates: p.proposal.creates.length, removals: p.proposal.removals.length }),
          changes,
          impact: impact({ affectedItems: changes.length, deletions: p.proposal.removals.length }),
        };
      },
      async execute(input, ctx) {
        const result = await applyProposalById(db, ctx.userId, input.previewId, null, ctx.now);
        return { data: result.applied, summary: msg("ai.result.scheduleApplied"), undo: { kind: "undoProposal", data: { proposalId: input.previewId } } };
      },
    },

    createReminder: {
      async preview(input, ctx) {
        if (input.taskId) await ownedTasks(db, ctx.userId, [input.taskId]);
        if (input.eventId) {
          const ev = (await db.from("calendar_events").select("id").eq("id", input.eventId).eq("user_id", ctx.userId).maybeSingle()).data;
          if (!ev) throw notFound();
        }
        return {
          summary: msg("ai.preview.createReminder", { at: input.remindAt.replace("T", " ") }),
          changes: [{ kind: "create", entity: "reminder", entityId: null, label: input.note ?? "", after: { remindAt: input.remindAt } }],
          impact: impact({ affectedItems: 1 }),
        };
      },
      async execute(input, ctx) {
        if (!deps.admin) throw new ToolHandlerError("ai.tools.requiresConfiguration");
        let title = input.note ?? "";
        if (input.taskId) title = (await ownedTasks(db, ctx.userId, [input.taskId]))[0]!.title;
        const [date, time] = input.remindAt.split("T") as [string, string];
        const fireAt = localDateTimeToInstant(date, time, ctx.timezone);
        if (fireAt.getTime() <= ctx.now.getTime()) throw new ToolHandlerError("ai.tools.reminderInPast");
        const row = unwrap(
          await deps.admin
            .from("notifications")
            .insert({
              user_id: ctx.userId,
              category: input.taskId ? "homework_deadline" : "study_session_reminder",
              title: (title || "Werloo").slice(0, 200),
              body: input.note?.slice(0, 1000) ?? null,
              task_id: input.taskId ?? null,
              calendar_event_id: input.eventId ?? null,
              scheduled_for: fireAt.toISOString(),
              dedupe_key: `reminder:${globalThis.crypto.randomUUID()}`,
              data: { source: "assistant" },
            })
            .select("id")
            .single(),
          "tools.reminder",
        );
        return { data: { reminderId: row.id, fireAt: fireAt.toISOString() }, summary: msg("ai.result.reminderCreated"), undo: { kind: "deleteReminder", data: { id: row.id } } };
      },
    },

    generateFlashcards: {
      async preview(input, ctx) {
        await requirePro(ctx, "flashcards.advanced");
        if (input.taskId) await ownedTasks(db, ctx.userId, [input.taskId]);
        await ownedSubject(db, ctx.userId, input.subjectId);
        return {
          summary: msg("ai.preview.generateFlashcards", { count: input.count }),
          changes: [{ kind: "create", entity: "flashcard_deck", entityId: null, label: input.topic ?? "", after: { count: input.count } }],
          impact: impact({ affectedItems: 1 }),
        };
      },
      async execute(input, ctx) {
        await requirePro(ctx, "flashcards.advanced");
        if (!deps.provider) throw new ToolHandlerError("ai.errors.notConfigured");
        const material = await gatherMaterial(db, ctx, input);
        const res = await aiFlashcards(deps.provider, {
          now: ctx.now,
          timezone: ctx.timezone,
          locale: ctx.locale,
          subjectName: material.subjectName,
          topics: input.topic ? [input.topic] : material.topics,
          material: material.text,
          maxCards: input.count,
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        });
        const deck = unwrap(
          await db
            .from("flashcard_decks")
            .insert({ title: (input.topic ?? material.title ?? "Flashcards").slice(0, 200), subject_id: material.subjectId, document_id: input.materialId ?? null, origin: "ai" })
            .select("id, title")
            .single(),
          "tools.deck",
        );
        if (res.data.cards.length) {
          await db.from("flashcards").insert(
            res.data.cards.map((c, i) => ({ deck_id: deck.id, front: c.front.slice(0, 2000), back: c.back.slice(0, 4000), hint: c.hint, tags: c.tags.slice(0, 10), sort_order: i })),
          );
        }
        return { data: { deckId: deck.id, title: deck.title, cards: res.data.cards.length }, summary: msg("ai.result.flashcardsCreated", { count: res.data.cards.length }), undo: { kind: "deleteDeck", data: { id: deck.id } } };
      },
    },

    generateQuiz: {
      async preview(input, ctx) {
        await requirePro(ctx, "practice_tests");
        if (input.taskId) await ownedTasks(db, ctx.userId, [input.taskId]);
        await ownedSubject(db, ctx.userId, input.subjectId);
        return {
          summary: msg("ai.preview.generateQuiz", { count: input.questionCount }),
          changes: [{ kind: "create", entity: "practice_test", entityId: null, label: input.topics?.join(", ") ?? "", after: { questions: input.questionCount } }],
          impact: impact({ affectedItems: 1 }),
        };
      },
      async execute(input, ctx) {
        await requirePro(ctx, "practice_tests");
        if (!deps.provider) throw new ToolHandlerError("ai.errors.notConfigured");
        const material = await gatherMaterial(db, ctx, input);
        const res = await aiQuiz(deps.provider, {
          now: ctx.now,
          timezone: ctx.timezone,
          locale: ctx.locale,
          subjectName: material.subjectName,
          topics: input.topics?.length ? input.topics : material.topics,
          material: material.text,
          questionCount: input.questionCount,
          ...(input.types ? { types: input.types } : {}),
          difficulty: input.difficulty,
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        });
        const quiz = unwrap(
          await db
            .from("quizzes")
            .insert({ title: (res.data.title || material.title || "Practice test").slice(0, 200), subject_id: material.subjectId, document_id: input.materialId ?? null, origin: "ai" })
            .select("id, title")
            .single(),
          "tools.quiz",
        );
        const typeMap: Record<string, "single_choice" | "multiple_choice" | "true_false" | "short_answer" | "open"> = {
          multiple_choice: "multiple_choice",
          short_answer: "short_answer",
          true_false: "true_false",
          calculation: "short_answer",
          matching: "open",
          open_ended: "open",
        };
        if (res.data.questions.length) {
          await db.from("quiz_questions").insert(
            res.data.questions.map((q, i) => {
              const { prompt, explanation, type, ...rest } = q;
              const singleChoice = type === "multiple_choice" && "correctOptionIndexes" in q && q.correctOptionIndexes.length === 1;
              return {
                quiz_id: quiz.id,
                position: i,
                question_type: singleChoice ? ("single_choice" as const) : typeMap[type]!,
                prompt: prompt.slice(0, 4000),
                options: ("options" in q ? q.options : []) as unknown as Json,
                correct_answer: { type, ...rest } as unknown as Json,
                explanation,
              };
            }),
          );
        }
        return { data: { quizId: quiz.id, title: quiz.title, questions: res.data.questions.length }, summary: msg("ai.result.quizCreated", { count: res.data.questions.length }), undo: { kind: "deleteQuiz", data: { id: quiz.id } } };
      },
    },

    createSubtasks: {
      async preview(input, ctx) {
        const [task] = await ownedTasks(db, ctx.userId, [input.taskId]);
        return {
          summary: msg("ai.preview.createSubtasks", { count: input.subtasks.length, title: task!.title }),
          changes: input.subtasks.map((s) => ({ kind: "create" as const, entity: "subtask" as const, entityId: null, label: s.title })),
          impact: impact({ affectedItems: input.subtasks.length }),
        };
      },
      async execute(input, ctx) {
        const [task] = await ownedTasks(db, ctx.userId, [input.taskId]);
        const existing = (await db.from("task_subtasks").select("sort_order").eq("task_id", task!.id).eq("user_id", ctx.userId)).data ?? [];
        const start = existing.reduce((m, s) => Math.max(m, s.sort_order + 1), 0);
        const rows = unwrap(
          await db
            .from("task_subtasks")
            .insert(input.subtasks.map((s, i) => ({ task_id: task!.id, title: s.title, estimated_minutes: s.estimatedMinutes ?? null, sort_order: start + i, origin: "ai" as const })))
            .select("id"),
          "tools.subtasks",
        );
        return { data: { created: rows.length }, summary: msg("ai.result.subtasksCreated", { count: rows.length }), undo: { kind: "deleteSubtasks", data: { ids: rows.map((r) => r.id) } } };
      },
    },

    // ── undo ──────────────────────────────────────────────────────────────
    async undo(_tool: MutatingToolName, payload, ctx) {
      const data = payload.data as Record<string, unknown>;
      switch (payload.kind) {
        case "deleteTasks":
          for (const id of data.taskIds as string[]) await db.from("tasks").update({ deleted_at: ctx.now.toISOString() }).eq("id", id).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "restoreDeleted":
          for (const id of data.taskIds as string[]) await db.from("tasks").update({ deleted_at: null }).eq("id", id).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "restoreTasks":
          for (const b of data.before as Array<{ id: string; values: TaskUpdate }>) await db.from("tasks").update(b.values).eq("id", b.id).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "undoProposal":
          await undoProposalById(db, ctx.userId, data.proposalId as string, ctx.now);
          return msg("ai.undo.done");
        case "deleteReminder":
          if (!deps.admin) throw new ToolHandlerError("ai.tools.requiresConfiguration");
          await deps.admin.from("notifications").delete().eq("id", data.id as string).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "deleteDeck":
          await db.from("flashcard_decks").update({ deleted_at: ctx.now.toISOString() }).eq("id", data.id as string).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "deleteQuiz":
          await db.from("quizzes").delete().eq("id", data.id as string).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        case "deleteSubtasks":
          await db.from("task_subtasks").delete().in("id", data.ids as string[]).eq("user_id", ctx.userId);
          return msg("ai.undo.done");
        default:
          throw new ToolHandlerError("ai.tools.notUndoable");
      }
    },
  };
  return handlers;
}

async function gatherMaterial(
  db: SylloClient,
  ctx: ToolContext,
  input: { taskId?: string | undefined; subjectId?: string | undefined; materialId?: string | undefined },
): Promise<{ text: string | null; topics: string[]; subjectId: string | null; subjectName: string | null; title: string | null }> {
  let text: string | null = null;
  let topics: string[] = [];
  let subjectId = input.subjectId ?? null;
  let title: string | null = null;
  if (input.taskId) {
    const [task] = await ownedTasks(db, ctx.userId, [input.taskId]);
    text = [task!.original_instructions, task!.description].filter(Boolean).join("\n\n") || null;
    topics = task!.tags;
    subjectId = subjectId ?? task!.subject_id;
    title = task!.title;
  }
  if (input.materialId) {
    const doc = (await db.from("documents").select("id, title, subject_id").eq("id", input.materialId).eq("user_id", ctx.userId).maybeSingle()).data;
    if (!doc) throw notFound();
    const chunks = (await db.from("document_chunks").select("content").eq("document_id", doc.id).eq("user_id", ctx.userId).order("chunk_index").limit(30)).data ?? [];
    text = [text, chunks.map((c) => c.content).join("\n")].filter(Boolean).join("\n\n").slice(0, 40_000) || null;
    subjectId = subjectId ?? doc.subject_id;
    title = title ?? doc.title;
  }
  const subjectName = subjectId ? ((await db.from("subjects").select("name").eq("id", subjectId).eq("user_id", ctx.userId).maybeSingle()).data?.name ?? null) : null;
  return { text, topics, subjectId, subjectName, title };
}

