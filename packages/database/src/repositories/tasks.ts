import type {
  SubjectRow,
  SylloClient,
  TaskAttachmentRow,
  TaskInsert,
  TaskRow,
  TaskSubtaskRow,
  TaskUpdate,
} from "../client";
import { RepositoryError, toRepositoryError, unwrap, unwrapMaybe } from "../errors";
import { mergeLockedFields, resolveTaskViewFilter, type TaskView, type TaskViewContext } from "../views";

export interface ListTasksOptions extends TaskViewContext {
  view: TaskView;
  subjectId?: string;
  assessmentId?: string;
  includeDeleted?: boolean;
  limit?: number;
}

/** Lists tasks for a named view (today, tomorrow, upcoming, overdue, week, all, completed, archived). */
export async function listTasks(client: SylloClient, options: ListTasksOptions): Promise<TaskRow[]> {
  const filter = resolveTaskViewFilter(options.view, options);
  let query = client.from("tasks").select("*").in("status", [...filter.statuses]);
  if (!options.includeDeleted) query = query.is("deleted_at", null);
  if (filter.requireDueDate) query = query.not("due_date", "is", null);
  if (filter.dueFrom) query = query.gte("due_date", filter.dueFrom);
  if (filter.dueTo) query = query.lte("due_date", filter.dueTo);
  if (options.subjectId) query = query.eq("subject_id", options.subjectId);
  if (options.assessmentId) query = query.eq("assessment_id", options.assessmentId);

  if (filter.order === "completed_desc") {
    query = query.order("completed_at", { ascending: false, nullsFirst: false });
  } else if (filter.order === "archived_desc") {
    query = query.order("archived_at", { ascending: false, nullsFirst: false });
  } else {
    query = query
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("due_time", { ascending: true, nullsFirst: false })
      .order("priority_score", { ascending: false, nullsFirst: false });
  }
  query = query.order("created_at", { ascending: true });
  if (options.limit) query = query.limit(options.limit);
  return unwrap(await query, `tasks.list:${options.view}`);
}

/** Active (todo/in-progress) tasks of one subject, soonest first. */
export async function listTasksBySubject(client: SylloClient, subjectId: string, options: TaskViewContext): Promise<TaskRow[]> {
  return listTasks(client, { ...options, view: "all", subjectId });
}

export type TaskWithDetails = TaskRow & {
  subject: SubjectRow | null;
  task_subtasks: TaskSubtaskRow[];
  task_attachments: TaskAttachmentRow[];
};

export async function getTask(client: SylloClient, id: string): Promise<TaskWithDetails> {
  const result = await client
    .from("tasks")
    .select("*, subject:subjects(*), task_subtasks(*), task_attachments(*)")
    .eq("id", id)
    .order("sort_order", { referencedTable: "task_subtasks", ascending: true })
    .single();
  return unwrap(result, "tasks.get") as TaskWithDetails;
}

/**
 * Creates a task. When `idempotency_key` is set and a task with that key already
 * exists (e.g. an offline queue retried), the existing task is returned.
 */
export async function createTask(client: SylloClient, input: TaskInsert): Promise<TaskRow> {
  const result = await client.from("tasks").insert(input).select("*").single();
  if (result.error?.code === "23505" && input.idempotency_key) {
    const existing = await client.from("tasks").select("*").eq("idempotency_key", input.idempotency_key).maybeSingle();
    const row = unwrapMaybe(existing, "tasks.create:idempotent");
    if (row) return row;
  }
  return unwrap(result, "tasks.create");
}

export interface UpdateTaskOptions {
  /** Optimistic concurrency: fail with `stale_version` unless the row is still at this version. */
  expectedVersion?: number;
  /** Record edited reconcilable fields in locked_fields so imports never overwrite them (default true). */
  lockEditedFields?: boolean;
}

export async function updateTask(
  client: SylloClient,
  id: string,
  patch: TaskUpdate,
  options: UpdateTaskOptions = {},
): Promise<TaskRow> {
  const lock = options.lockEditedFields ?? true;
  let finalPatch: TaskUpdate = patch;
  if (lock) {
    const current = unwrap(await client.from("tasks").select("locked_fields").eq("id", id).single(), "tasks.update:read");
    const merged = mergeLockedFields(current.locked_fields, patch as Record<string, unknown>);
    if (merged.length !== current.locked_fields.length) finalPatch = { ...patch, locked_fields: merged };
  }
  let query = client.from("tasks").update(finalPatch).eq("id", id);
  if (options.expectedVersion !== undefined) query = query.eq("version", options.expectedVersion);
  const result = await query.select("*").maybeSingle();
  if (result.error) throw toRepositoryError(result.error, "tasks.update");
  if (!result.data) {
    throw new RepositoryError(
      options.expectedVersion !== undefined ? "stale_version" : "not_found",
      options.expectedVersion !== undefined
        ? "The task was changed on another device. Reload and try again."
        : "Task not found",
      { operation: "tasks.update" },
    );
  }
  return result.data;
}

const statusOnly = { lockEditedFields: false } as const;

export function completeTask(client: SylloClient, id: string, actualMinutes?: number): Promise<TaskRow> {
  return updateTask(
    client,
    id,
    actualMinutes === undefined ? { status: "completed" } : { status: "completed", actual_minutes: actualMinutes },
    statusOnly,
  );
}

export function uncompleteTask(client: SylloClient, id: string): Promise<TaskRow> {
  return updateTask(client, id, { status: "todo" }, statusOnly);
}

export function archiveTask(client: SylloClient, id: string): Promise<TaskRow> {
  return updateTask(client, id, { status: "archived" }, statusOnly);
}

export function unarchiveTask(client: SylloClient, id: string): Promise<TaskRow> {
  return updateTask(client, id, { status: "todo" }, statusOnly);
}

export function setTaskProgress(client: SylloClient, id: string, progressPercent: number): Promise<TaskRow> {
  const progress = Math.max(0, Math.min(100, Math.round(progressPercent)));
  return updateTask(
    client,
    id,
    { progress_percent: progress, ...(progress > 0 && progress < 100 ? { status: "in_progress" as const } : {}) },
    statusOnly,
  );
}

/** Moves the task to the trash (restorable for 30 days). */
export function softDeleteTask(client: SylloClient, id: string): Promise<TaskRow> {
  return updateTask(client, id, { deleted_at: new Date().toISOString() }, statusOnly);
}

export function restoreTask(client: SylloClient, id: string): Promise<TaskRow> {
  return updateTask(client, id, { deleted_at: null }, statusOnly);
}

/** Copies a task and its subtasks as a fresh, manual, not-started task. */
export async function duplicateTask(
  client: SylloClient,
  id: string,
  overrides: Partial<Pick<TaskInsert, "title" | "due_date" | "due_time">> = {},
): Promise<TaskRow> {
  const source = await getTask(client, id);
  const copy: TaskInsert = {
    subject_id: source.subject_id,
    assessment_id: source.assessment_id,
    title: overrides.title ?? source.title,
    description: source.description,
    original_instructions: source.original_instructions,
    ai_summary: source.ai_summary,
    ai_suggested_steps: source.ai_suggested_steps,
    task_type: source.task_type,
    custom_type_label: source.custom_type_label,
    due_date: overrides.due_date !== undefined ? overrides.due_date : source.due_date,
    due_time: overrides.due_time !== undefined ? overrides.due_time : source.due_time,
    estimated_minutes: source.estimated_minutes,
    difficulty: source.difficulty,
    importance: source.importance,
    manual_priority: source.manual_priority,
    notes: source.notes,
    tags: source.tags,
    reminder_settings: source.reminder_settings,
    source: "manual",
  };
  const created = await createTask(client, copy);
  if (source.task_subtasks.length > 0) {
    const subtasks = source.task_subtasks.map((s) => ({
      task_id: created.id,
      title: s.title,
      sort_order: s.sort_order,
      estimated_minutes: s.estimated_minutes,
      origin: s.origin,
    }));
    unwrap(await client.from("task_subtasks").insert(subtasks).select("id"), "tasks.duplicate:subtasks");
  }
  return created;
}

/** Tasks changed since `since` (ISO instant), including soft-deleted ones — for incremental sync. */
export async function listTasksChangedSince(client: SylloClient, since: string): Promise<TaskRow[]> {
  return unwrap(
    await client.from("tasks").select("*").gt("updated_at", since).order("updated_at", { ascending: true }),
    "tasks.changedSince",
  );
}

export async function listTaskHistory(client: SylloClient, taskId: string) {
  return unwrap(
    await client.from("task_history").select("*").eq("task_id", taskId).order("created_at", { ascending: false }),
    "tasks.history",
  );
}
