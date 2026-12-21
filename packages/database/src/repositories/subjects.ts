import type { SubjectInsert, SubjectRow, SubjectUpdate, SylloClient } from "../client";
import { unwrap } from "../errors";

export interface ListSubjectsOptions {
  includeArchived?: boolean;
  includeDeleted?: boolean;
  termId?: string;
}

export async function listSubjects(client: SylloClient, options: ListSubjectsOptions = {}): Promise<SubjectRow[]> {
  let query = client.from("subjects").select("*");
  if (!options.includeDeleted) query = query.is("deleted_at", null);
  if (!options.includeArchived) query = query.is("archived_at", null);
  if (options.termId) query = query.eq("term_id", options.termId);
  const result = await query.order("sort_order", { ascending: true }).order("name", { ascending: true });
  return unwrap(result, "subjects.list");
}

export async function getSubject(client: SylloClient, id: string): Promise<SubjectRow> {
  return unwrap(await client.from("subjects").select("*").eq("id", id).single(), "subjects.get");
}

export async function createSubject(client: SylloClient, input: SubjectInsert): Promise<SubjectRow> {
  return unwrap(await client.from("subjects").insert(input).select("*").single(), "subjects.create");
}

export async function updateSubject(client: SylloClient, id: string, patch: SubjectUpdate): Promise<SubjectRow> {
  return unwrap(await client.from("subjects").update(patch).eq("id", id).select("*").single(), "subjects.update");
}

/** Soft delete; the row is purged after 30 days. Tasks keep their data (subject_id is set null on purge). */
export async function softDeleteSubject(client: SylloClient, id: string): Promise<SubjectRow> {
  return updateSubject(client, id, { deleted_at: new Date().toISOString() });
}

export async function restoreSubject(client: SylloClient, id: string): Promise<SubjectRow> {
  return updateSubject(client, id, { deleted_at: null });
}

export async function archiveSubject(client: SylloClient, id: string, archived = true): Promise<SubjectRow> {
  return updateSubject(client, id, { archived_at: archived ? new Date().toISOString() : null });
}

/** Persists a new order: ids[i] gets sort_order i. */
export async function reorderSubjects(client: SylloClient, ids: readonly string[]): Promise<void> {
  await Promise.all(ids.map((id, index) => updateSubject(client, id, { sort_order: index })));
}
