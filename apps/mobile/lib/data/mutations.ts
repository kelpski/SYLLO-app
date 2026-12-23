/**
 * All writes go through the offline queue (works offline, replayed through the repositories
 * with idempotency keys and version checks). Each function returns the queued mutation so the
 * caller can offer Undo (`queue.cancel`, or an inverse mutation once sent).
 */
import type { StudySessionRow, TaskInsert, TaskRow, TaskSubtaskRow, TaskUpdate } from "@syllo/database";
import { addDaysLocal } from "@syllo/utils";
import * as Crypto from "expo-crypto";

import type { SyncEngine } from "../offline/syncEngine";
import type { Mutation } from "../offline/types";

type Engine = SyncEngine;

export function newId(): string {
  return Crypto.randomUUID();
}

export function createTask(engine: Engine, input: Omit<TaskInsert, "id" | "user_id">): Promise<Mutation> {
  return engine.enqueue({ entity: "task", entityId: newId(), op: "create", payload: { status: "todo", source: "manual", ...input } });
}

export function updateTask(engine: Engine, task: Pick<TaskRow, "id" | "version">, patch: TaskUpdate, lockEditedFields = true) {
  return engine.enqueue({
    entity: "task",
    entityId: task.id,
    op: "update",
    payload: { ...patch, ...(lockEditedFields ? {} : { _lockEditedFields: false }) },
    baseVersion: task.version,
  });
}

export function setTaskCompleted(engine: Engine, task: Pick<TaskRow, "id" | "version">, completed: boolean, actualMinutes?: number) {
  return updateTask(
    engine,
    task,
    completed ? { status: "completed", ...(actualMinutes !== undefined ? { actual_minutes: actualMinutes } : {}) } : { status: "todo" },
    false,
  );
}

/** Move the due date by `days` (default: tomorrow relative to the current due date or today). */
export function postponeTask(engine: Engine, task: Pick<TaskRow, "id" | "version" | "due_date">, today: string, days = 1) {
  const base = task.due_date && task.due_date >= today ? task.due_date : today;
  return updateTask(engine, task, { due_date: addDaysLocal(base, days) });
}

export function deleteTask(engine: Engine, task: Pick<TaskRow, "id">) {
  return engine.enqueue({ entity: "task", entityId: task.id, op: "delete", payload: {} });
}

export function createSubtask(engine: Engine, taskId: string, title: string, sortOrder: number) {
  return engine.enqueue({ entity: "subtask", entityId: newId(), op: "create", payload: { task_id: taskId, title, sort_order: sortOrder } });
}

export function toggleSubtask(engine: Engine, s: Pick<TaskSubtaskRow, "id" | "version">, done: boolean) {
  return engine.enqueue({ entity: "subtask", entityId: s.id, op: "update", payload: { is_completed: done }, baseVersion: s.version });
}

export function deleteSubtask(engine: Engine, s: Pick<TaskSubtaskRow, "id">) {
  return engine.enqueue({ entity: "subtask", entityId: s.id, op: "delete", payload: {} });
}

/** Drag-to-reschedule: only flexible, unlocked, planned sessions are movable (checked by callers). */
export function moveSession(engine: Engine, s: Pick<StudySessionRow, "id" | "version">, start: Date, end: Date) {
  return engine.enqueue({
    entity: "study_session",
    entityId: s.id,
    op: "update",
    payload: { starts_at: start.toISOString(), ends_at: end.toISOString() },
    baseVersion: s.version,
  });
}

export interface FocusLog {
  taskId: string | null;
  task?: Pick<TaskRow, "id" | "version" | "actual_minutes" | "subject_id"> | null;
  /** Planned session being worked on, if any. */
  session?: Pick<StudySessionRow, "id" | "version"> | null;
  startedAt: Date;
  endedAt: Date;
  focusMinutes: number;
  plannedMinutes: number;
  notes: string | null;
  completedTask: boolean;
  progressDelta: number | null;
}

/** End-of-session questionnaire → `study_sessions` actual minutes + `tasks.actual_minutes`. */
export async function logFocusSession(engine: Engine, log: FocusLog): Promise<void> {
  const minutes = Math.max(1, Math.round(log.focusMinutes));
  if (log.session) {
    await engine.enqueue({
      entity: "study_session",
      entityId: log.session.id,
      op: "update",
      payload: {
        status: "completed",
        actual_minutes: minutes,
        started_at: log.startedAt.toISOString(),
        completed_at: log.endedAt.toISOString(),
        notes: log.notes,
        progress_delta: log.progressDelta,
      },
      baseVersion: log.session.version,
    });
  } else {
    await engine.enqueue({
      entity: "study_session",
      entityId: newId(),
      op: "create",
      payload: {
        task_id: log.taskId,
        subject_id: log.task?.subject_id ?? null,
        starts_at: log.startedAt.toISOString(),
        ends_at: log.endedAt.toISOString(),
        planned_minutes: Math.max(1, Math.round(log.plannedMinutes)),
        actual_minutes: minutes,
        status: "completed",
        is_flexible: false,
        is_locked: true,
        started_at: log.startedAt.toISOString(),
        completed_at: log.endedAt.toISOString(),
        notes: log.notes,
        progress_delta: log.progressDelta,
      },
    });
  }
  if (log.task) {
    await updateTask(
      engine,
      log.task,
      {
        actual_minutes: (log.task.actual_minutes ?? 0) + minutes,
        ...(log.completedTask ? { status: "completed" as const } : { status: "in_progress" as const }),
      },
      false,
    );
  }
}
