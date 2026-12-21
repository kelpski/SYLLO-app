import type { DbEnum, StudySessionInsert, StudySessionRow, StudySessionUpdate, SylloClient } from "../client";
import { unwrap } from "../errors";

export async function listStudySessions(
  client: SylloClient,
  range: { from: Date; to: Date; taskId?: string; statuses?: DbEnum<"study_session_status">[] },
): Promise<StudySessionRow[]> {
  let query = client
    .from("study_sessions")
    .select("*")
    .is("deleted_at", null)
    .lt("starts_at", range.to.toISOString())
    .gt("ends_at", range.from.toISOString());
  if (range.taskId) query = query.eq("task_id", range.taskId);
  if (range.statuses?.length) query = query.in("status", range.statuses);
  return unwrap(await query.order("starts_at"), "sessions.list");
}

export async function listStudySessionsForTask(client: SylloClient, taskId: string): Promise<StudySessionRow[]> {
  return unwrap(
    await client.from("study_sessions").select("*").eq("task_id", taskId).is("deleted_at", null).order("starts_at"),
    "sessions.forTask",
  );
}

export async function createStudySession(client: SylloClient, input: StudySessionInsert): Promise<StudySessionRow> {
  return unwrap(await client.from("study_sessions").insert(input).select("*").single(), "sessions.create");
}

export async function createStudySessions(client: SylloClient, inputs: StudySessionInsert[]): Promise<StudySessionRow[]> {
  if (inputs.length === 0) return [];
  return unwrap(await client.from("study_sessions").insert(inputs).select("*"), "sessions.createMany");
}

export async function updateStudySession(client: SylloClient, id: string, patch: StudySessionUpdate): Promise<StudySessionRow> {
  return unwrap(await client.from("study_sessions").update(patch).eq("id", id).select("*").single(), "sessions.update");
}

export function updateStudySessionStatus(
  client: SylloClient,
  id: string,
  status: DbEnum<"study_session_status">,
  details: { actualMinutes?: number; progressDelta?: number; notes?: string } = {},
): Promise<StudySessionRow> {
  const patch: StudySessionUpdate = { status };
  if (details.actualMinutes !== undefined) patch.actual_minutes = details.actualMinutes;
  if (details.progressDelta !== undefined) patch.progress_delta = details.progressDelta;
  if (details.notes !== undefined) patch.notes = details.notes;
  return updateStudySession(client, id, patch);
}

export function softDeleteStudySession(client: SylloClient, id: string): Promise<StudySessionRow> {
  return updateStudySession(client, id, { deleted_at: new Date().toISOString() });
}
