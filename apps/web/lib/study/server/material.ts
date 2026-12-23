import "server-only";

import { ApiError } from "@syllo/api";
import type { SylloClient } from "@syllo/database";
import { materialWithPageMarkers } from "../chunking";

export interface MaterialSource {
  documentId: string;
  title: string;
  subjectId: string | null;
  text: string;
  truncated: boolean;
  pageNumbers: Set<number>;
}

/** The student's own extracted text of a document, with [page n] markers (RLS-scoped). */
export async function loadDocumentMaterial(db: SylloClient, documentId: string, maxChars = 30_000): Promise<MaterialSource> {
  const { data: doc } = await db.from("documents").select("id, title, subject_id, processing_status").eq("id", documentId).is("deleted_at", null).maybeSingle();
  if (!doc) throw new ApiError("not_found", "Document not found.");
  const { data: chunks } = await db.from("document_chunks").select("page_number, content, chunk_index").eq("document_id", documentId).order("chunk_index").limit(2000);
  if (!chunks?.length) throw new ApiError("validation_failed", "This document has no extracted text yet.", { details: { reason: "no_text" } });
  const { text, truncated } = materialWithPageMarkers(
    chunks.map((c) => ({ pageNumber: c.page_number, content: c.content })),
    maxChars,
  );
  return {
    documentId: doc.id,
    title: doc.title,
    subjectId: doc.subject_id,
    text,
    truncated,
    pageNumbers: new Set(chunks.map((c) => c.page_number).filter((p): p is number => p !== null)),
  };
}

export async function subjectName(db: SylloClient, subjectId: string | null | undefined): Promise<string | null> {
  if (!subjectId) return null;
  const { data } = await db.from("subjects").select("name").eq("id", subjectId).maybeSingle();
  return data?.name ?? null;
}

/** Task context (teacher instructions are untrusted data: wrapped by the AI layer). */
export async function loadTaskMaterial(db: SylloClient, taskId: string) {
  const { data: task } = await db.from("tasks").select("id, title, description, original_instructions, subject_id, assessment_id, due_date, task_type, estimated_minutes").eq("id", taskId).is("deleted_at", null).maybeSingle();
  if (!task) throw new ApiError("not_found", "Task not found.");
  const material = [task.title, task.description, task.original_instructions].filter(Boolean).join("\n\n");
  return { task, material };
}
