import type {
  GradeInsert,
  GradeRow,
  GradeUpdate,
  GradeWeightInsert,
  GradeWeightRow,
  SylloClient,
} from "../client";
import { assertOk, unwrap } from "../errors";

export interface ListGradesOptions {
  subjectId?: string;
  termId?: string;
  /** Include hypothetical grades from the grade simulator (default false). */
  includePredicted?: boolean;
  from?: string;
  to?: string;
}

export async function listGrades(client: SylloClient, options: ListGradesOptions = {}): Promise<GradeRow[]> {
  let query = client.from("grades").select("*");
  if (options.subjectId) query = query.eq("subject_id", options.subjectId);
  if (options.termId) query = query.eq("term_id", options.termId);
  if (!options.includePredicted) query = query.eq("is_predicted", false);
  if (options.from) query = query.gte("graded_on", options.from);
  if (options.to) query = query.lte("graded_on", options.to);
  return unwrap(await query.order("graded_on", { ascending: false }).order("created_at", { ascending: false }), "grades.list");
}

export async function createGrade(client: SylloClient, input: GradeInsert): Promise<GradeRow> {
  return unwrap(await client.from("grades").insert(input).select("*").single(), "grades.create");
}

export async function updateGrade(client: SylloClient, id: string, patch: GradeUpdate): Promise<GradeRow> {
  return unwrap(await client.from("grades").update(patch).eq("id", id).select("*").single(), "grades.update");
}

export async function deleteGrade(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("grades").delete().eq("id", id), "grades.delete");
}

export async function listGradeWeights(client: SylloClient, subjectId?: string): Promise<GradeWeightRow[]> {
  let query = client.from("grade_weights").select("*");
  if (subjectId) query = query.eq("subject_id", subjectId);
  return unwrap(await query.order("category"), "gradeWeights.list");
}

/** Insert-or-update one weight per (subject, term, category). */
export async function upsertGradeWeight(client: SylloClient, input: GradeWeightInsert): Promise<GradeWeightRow> {
  return unwrap(
    await client
      .from("grade_weights")
      .upsert(input, { onConflict: "user_id,subject_id,term_id,category" })
      .select("*")
      .single(),
    "gradeWeights.upsert",
  );
}
