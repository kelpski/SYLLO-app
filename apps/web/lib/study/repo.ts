/**
 * Study-environment data access that @syllo/database does not cover yet (folders, chunks,
 * storage, task links, quizzes, assessments, study plans, reviews). Every query runs with
 * the caller's client, so Row Level Security scopes it to the signed-in student.
 */
import {
  assertOk,
  unwrap,
  unwrapMaybe,
  type AssessmentRow,
  type DocumentChunkRow,
  type FolderRow,
  type QuizAnswerRow,
  type QuizAttemptRow,
  type QuizQuestionRow,
  type QuizRow,
  type StudyPlanRow,
  type StudyPlanVersionRow,
  type StudySessionRow,
  type SylloClient,
  type TaskAttachmentRow,
  type TaskRow,
  type TablesInsert,
} from "@syllo/database";

export const DOCUMENTS_BUCKET = "documents";

// ── folders ─────────────────────────────────────────────────────────────────

export async function listFolders(db: SylloClient): Promise<FolderRow[]> {
  return unwrap(await db.from("folders").select("*").order("sort_order").order("name"), "folders.list");
}

export async function createFolder(db: SylloClient, input: { name: string; subject_id?: string | null; parent_id?: string | null }): Promise<FolderRow> {
  return unwrap(await db.from("folders").insert({ name: input.name.trim().slice(0, 120), subject_id: input.subject_id ?? null, parent_id: input.parent_id ?? null }).select("*").single(), "folders.create");
}

export async function renameFolder(db: SylloClient, id: string, name: string): Promise<FolderRow> {
  return unwrap(await db.from("folders").update({ name: name.trim().slice(0, 120) }).eq("id", id).select("*").single(), "folders.rename");
}

/** Deletes a folder; its documents stay (folder_id is set null by the FK). */
export async function deleteFolder(db: SylloClient, id: string): Promise<void> {
  assertOk(await db.from("folders").delete().eq("id", id), "folders.delete");
}

// ── documents ───────────────────────────────────────────────────────────────

export type ChunkView = Pick<DocumentChunkRow, "id" | "document_id" | "chunk_index" | "page_number" | "content">;

export async function listChunks(db: SylloClient, documentId: string): Promise<ChunkView[]> {
  return unwrap(
    await db.from("document_chunks").select("id, document_id, chunk_index, page_number, content").eq("document_id", documentId).order("chunk_index").limit(5000),
    "chunks.list",
  );
}

export async function uploadDocumentFile(db: SylloClient, path: string, file: Blob, contentType: string): Promise<void> {
  const { error } = await db.storage.from(DOCUMENTS_BUCKET).upload(path, file, { contentType, upsert: false, cacheControl: "3600" });
  if (error) throw error;
}

export async function removeDocumentFile(db: SylloClient, path: string): Promise<void> {
  await db.storage.from(DOCUMENTS_BUCKET).remove([path]);
}

/** Short-lived signed URL (10 minutes) for the private bucket. */
export async function signedDocumentUrl(db: SylloClient, path: string, expiresIn = 600): Promise<string> {
  const { data, error } = await db.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, expiresIn);
  if (error || !data) throw error ?? new Error("No signed URL");
  return data.signedUrl;
}

// ── task links (documents ↔ assignments/tests via task_attachments) ────────

export async function listDocumentTaskLinks(db: SylloClient): Promise<TaskAttachmentRow[]> {
  return unwrap(await db.from("task_attachments").select("*").eq("storage_bucket", DOCUMENTS_BUCKET), "taskLinks.list");
}

export async function linkDocumentToTask(db: SylloClient, doc: { storage_path: string; title: string; mime_type: string | null; size_bytes: number | null }, taskId: string): Promise<TaskAttachmentRow> {
  return unwrap(
    await db
      .from("task_attachments")
      .insert({ task_id: taskId, storage_bucket: DOCUMENTS_BUCKET, storage_path: doc.storage_path, file_name: doc.title.slice(0, 255), mime_type: doc.mime_type, size_bytes: doc.size_bytes })
      .select("*")
      .single(),
    "taskLinks.create",
  );
}

export async function unlinkDocumentFromTask(db: SylloClient, attachmentId: string): Promise<void> {
  assertOk(await db.from("task_attachments").delete().eq("id", attachmentId), "taskLinks.delete");
}

// ── tasks & assessments used by exam prep / analytics ──────────────────────

export const PREP_TASK_TYPES = ["test", "exam", "summative_assessment", "formative_assessment"] as const;

/** All tasks (any status) — analytics needs completed history too. */
export async function listAllTasks(db: SylloClient, limit = 2000): Promise<TaskRow[]> {
  return unwrap(await db.from("tasks").select("*").is("deleted_at", null).order("created_at", { ascending: false }).limit(limit), "tasks.all");
}

export async function listAssessments(db: SylloClient): Promise<AssessmentRow[]> {
  return unwrap(await db.from("assessments").select("*").order("scheduled_on", { ascending: true, nullsFirst: false }).limit(500), "assessments.list");
}

/**
 * Practice tests and revision plans attach to `assessments`. When the student prepares for a
 * test that only exists as a task, an assessment row is created from the task and linked to it.
 */
export async function ensureAssessmentForTask(db: SylloClient, task: TaskRow): Promise<string> {
  if (task.assessment_id) return task.assessment_id;
  const created = unwrap(
    await db
      .from("assessments")
      .insert({
        title: task.title.slice(0, 300),
        subject_id: task.subject_id,
        assessment_type: task.task_type,
        scheduled_on: task.due_date,
        scheduled_time: task.due_time,
        description: task.description,
      })
      .select("id")
      .single(),
    "assessments.fromTask",
  );
  assertOk(await db.from("tasks").update({ assessment_id: created.id }).eq("id", task.id), "tasks.linkAssessment");
  return created.id;
}

export async function listSessionsBetween(db: SylloClient, from: Date, to: Date): Promise<StudySessionRow[]> {
  return unwrap(
    await db.from("study_sessions").select("*").is("deleted_at", null).gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at").limit(5000),
    "sessions.between",
  );
}

export async function listSessionsForAssessments(db: SylloClient, assessmentIds: readonly string[], taskIds: readonly string[]): Promise<StudySessionRow[]> {
  if (!assessmentIds.length && !taskIds.length) return [];
  const ors = [
    assessmentIds.length ? `assessment_id.in.(${assessmentIds.join(",")})` : null,
    taskIds.length ? `task_id.in.(${taskIds.join(",")})` : null,
  ].filter(Boolean);
  return unwrap(await db.from("study_sessions").select("*").is("deleted_at", null).or(ors.join(",")).order("starts_at").limit(5000), "sessions.forAssessments");
}

// ── quizzes ─────────────────────────────────────────────────────────────────

export async function listQuizzes(db: SylloClient): Promise<QuizRow[]> {
  return unwrap(await db.from("quizzes").select("*").order("created_at", { ascending: false }).limit(300), "quizzes.list");
}

export async function getQuizWithQuestions(db: SylloClient, quizId: string): Promise<{ quiz: QuizRow; questions: QuizQuestionRow[] }> {
  const [quiz, questions] = await Promise.all([
    db.from("quizzes").select("*").eq("id", quizId).single(),
    db.from("quiz_questions").select("*").eq("quiz_id", quizId).order("position"),
  ]);
  return { quiz: unwrap(quiz, "quizzes.get"), questions: unwrap(questions, "quizzes.questions") };
}

export async function deleteQuiz(db: SylloClient, quizId: string): Promise<void> {
  assertOk(await db.from("quizzes").delete().eq("id", quizId), "quizzes.delete");
}

export async function listAttempts(db: SylloClient, quizIds?: readonly string[]): Promise<QuizAttemptRow[]> {
  let q = db.from("quiz_attempts").select("*").order("started_at", { ascending: false }).limit(1000);
  if (quizIds) {
    if (!quizIds.length) return [];
    q = q.in("quiz_id", [...quizIds]);
  }
  return unwrap(await q, "attempts.list");
}

export async function startAttempt(db: SylloClient, quizId: string, startedAt: Date): Promise<QuizAttemptRow> {
  return unwrap(await db.from("quiz_attempts").insert({ quiz_id: quizId, started_at: startedAt.toISOString() }).select("*").single(), "attempts.start");
}

export async function saveAttemptResults(
  db: SylloClient,
  attempt: { id: string; startedAt: Date; completedAt: Date; score: number | null; maxScore: number },
  answers: readonly Omit<TablesInsert<"quiz_answers">, "attempt_id" | "user_id">[],
): Promise<{ attempt: QuizAttemptRow; answers: QuizAnswerRow[] }> {
  const rows = answers.map((a) => ({ ...a, attempt_id: attempt.id }));
  const saved = rows.length ? unwrap(await db.from("quiz_answers").upsert(rows, { onConflict: "attempt_id,question_id" }).select("*"), "answers.save") : [];
  const updated = unwrap(
    await db
      .from("quiz_attempts")
      .update({
        completed_at: attempt.completedAt.toISOString(),
        score: attempt.score,
        max_score: attempt.maxScore,
        duration_seconds: Math.max(0, Math.round((attempt.completedAt.getTime() - attempt.startedAt.getTime()) / 1000)),
      })
      .eq("id", attempt.id)
      .select("*")
      .single(),
    "attempts.complete",
  );
  return { attempt: updated, answers: saved };
}

export async function listAnswers(db: SylloClient, attemptId: string): Promise<QuizAnswerRow[]> {
  return unwrap(await db.from("quiz_answers").select("*").eq("attempt_id", attemptId), "answers.list");
}

export async function updateAnswerEvaluation(db: SylloClient, answerId: string, patch: { is_correct: boolean | null; points_awarded: number | null }): Promise<void> {
  assertOk(await db.from("quiz_answers").update(patch).eq("id", answerId), "answers.evaluate");
}

export async function updateAttemptScore(db: SylloClient, attemptId: string, score: number): Promise<void> {
  assertOk(await db.from("quiz_attempts").update({ score }).eq("id", attemptId), "attempts.rescore");
}

// ── study plans ─────────────────────────────────────────────────────────────

export async function listStudyPlans(db: SylloClient): Promise<StudyPlanRow[]> {
  return unwrap(await db.from("study_plans").select("*").neq("status", "archived").order("created_at", { ascending: false }).limit(300), "plans.list");
}

export async function latestPlanVersion(db: SylloClient, planId: string): Promise<StudyPlanVersionRow | null> {
  return unwrapMaybe(
    await db.from("study_plan_versions").select("*").eq("plan_id", planId).is("superseded_at", null).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    "plans.latestVersion",
  );
}

export async function acceptPlanVersion(db: SylloClient, planId: string, versionId: string): Promise<void> {
  assertOk(await db.from("study_plan_versions").update({ accepted_at: new Date().toISOString() }).eq("id", versionId), "plans.accept");
  assertOk(await db.from("study_plans").update({ status: "active" }).eq("id", planId), "plans.activate");
}

// ── flashcard reviews ───────────────────────────────────────────────────────

export async function listReviewsForCards(db: SylloClient, cardIds: readonly string[], limit = 500) {
  if (!cardIds.length) return [];
  return unwrap(
    await db.from("flashcard_reviews").select("id, flashcard_id, rating, reviewed_at, new_interval_days, previous_interval_days").in("flashcard_id", [...cardIds]).order("reviewed_at", { ascending: false }).limit(limit),
    "reviews.list",
  );
}

export async function listAllFlashcards(db: SylloClient) {
  return unwrap(
    await db.from("flashcards").select("*, flashcard_decks!inner(deleted_at)").is("flashcard_decks.deleted_at", null).limit(5000),
    "cards.all",
  ).map(({ flashcard_decks: _d, ...card }) => card);
}

export async function listCurrentPlanVersions(db: SylloClient, planIds: readonly string[]): Promise<StudyPlanVersionRow[]> {
  if (!planIds.length) return [];
  return unwrap(await db.from("study_plan_versions").select("*").in("plan_id", [...planIds]).is("superseded_at", null).order("version_number", { ascending: false }), "plans.currentVersions");
}
