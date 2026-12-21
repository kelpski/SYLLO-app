import type { SchoolLessonInsert, SchoolLessonRow, SchoolLessonUpdate, SylloClient } from "../client";
import { assertOk, unwrap } from "../errors";

/** The weekly timetable ordered by ISO weekday and start time. Pass `weekday` (1–7) for one day. */
export async function listSchoolLessons(
  client: SylloClient,
  options: { weekday?: number; termId?: string } = {},
): Promise<SchoolLessonRow[]> {
  let query = client.from("school_lessons").select("*");
  if (options.weekday !== undefined) query = query.eq("weekday", options.weekday);
  if (options.termId) query = query.eq("term_id", options.termId);
  return unwrap(await query.order("weekday").order("start_time"), "lessons.list");
}

export async function createSchoolLesson(client: SylloClient, input: SchoolLessonInsert): Promise<SchoolLessonRow> {
  return unwrap(await client.from("school_lessons").insert(input).select("*").single(), "lessons.create");
}

export async function createSchoolLessons(client: SylloClient, inputs: SchoolLessonInsert[]): Promise<SchoolLessonRow[]> {
  if (inputs.length === 0) return [];
  return unwrap(await client.from("school_lessons").insert(inputs).select("*"), "lessons.createMany");
}

export async function updateSchoolLesson(client: SylloClient, id: string, patch: SchoolLessonUpdate): Promise<SchoolLessonRow> {
  return unwrap(await client.from("school_lessons").update(patch).eq("id", id).select("*").single(), "lessons.update");
}

export async function deleteSchoolLesson(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("school_lessons").delete().eq("id", id), "lessons.delete");
}
