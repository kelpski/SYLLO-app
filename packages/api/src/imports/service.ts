/**
 * Smart Import: validate → store (private `imports` bucket, `<uid>/…`) → dedupe by content hash →
 * extract (AI, or the deterministic lexicon for pasted text) → review candidates with duplicate
 * detection → confirm (idempotent task creation, merges respect locked_fields) → delete uploads.
 */
import {
  extractFromImport,
  extractFromTextWithoutAi,
  type AiProvider,
  type ExtractFromImportResult,
  type ImportCandidate,
  type KnownSubject,
} from "@syllo/ai";
import type { ImportBatchRow, ImportCandidateRow, Json, SylloClient, TaskRow, TaskUpdate } from "@syllo/database";
import { createTask, unwrap } from "@syllo/database";
import { sniffMimeType, validateImportFiles, validateImportText, type ImportSourceId } from "@syllo/integrations";
import { contentHash, findDuplicate, type DuplicateCandidate } from "@syllo/planning-engine";
import type { TaskType } from "@syllo/types";
import { resolveFirstDate } from "@syllo/utils";
import { ApiError } from "../errors";

export const IMPORT_KINDS_API = ["screenshot", "photo", "pdf", "text", "timetable"] as const;
export type ImportKindApi = (typeof IMPORT_KINDS_API)[number];

export interface ImportFile {
  name: string;
  type: string;
  bytes: Uint8Array;
}

export interface CreateImportInput {
  kind: ImportKindApi;
  text?: string;
  files?: ImportFile[];
  retainUpload?: boolean;
  /** Text layer of an uploaded PDF (extracted by the caller). Lets PDFs import without vision AI. */
  extractedText?: string | null;
}

export interface ImportDeps {
  db: SylloClient;
  userId: string;
  provider: AiProvider | null;
  now: Date;
  timezone: string;
  locale: "lv" | "en";
  /** Called before an AI extraction (usage limits); throws to refuse. */
  beforeAiExtraction?: () => Promise<void>;
  afterAiExtraction?: (usage: { inputTokens: number; outputTokens: number } | null) => Promise<void>;
}

const sourceOf = (kind: ImportKindApi): ImportSourceId => (kind === "text" ? "text" : kind === "pdf" ? "pdf" : "screenshot");
const taskSourceOf = (kind: string) => (kind === "text" ? "text_import" : kind === "pdf" ? "pdf_import" : "screenshot_import");

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const BINARY_IMPORT_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif", "application/pdf"]);

function safeName(name: string): string {
  return name.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-80) || "upload";
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function listCandidates(db: SylloClient, userId: string, batchId: string): Promise<ImportCandidateRow[]> {
  return unwrap(await db.from("import_candidates").select("*").eq("batch_id", batchId).eq("user_id", userId).order("position"), "imports.candidates") as ImportCandidateRow[];
}

function toDuplicateCandidate(t: TaskRow): DuplicateCandidate {
  return {
    id: t.id,
    title: t.title,
    instructions: t.original_instructions,
    subjectId: t.subject_id,
    dueDate: t.due_date,
    source: t.source,
    sourceExternalId: t.source_external_id,
    contentHash: contentHash({ title: t.title, instructions: t.original_instructions, subjectId: t.subject_id, dueDate: t.due_date }),
  };
}

/** Maps extracted candidates to import_candidates rows with duplicate detection against open tasks. */
export function buildCandidateRows(
  result: ExtractFromImportResult,
  existing: readonly TaskRow[],
  ctx: { userId: string; batchId: string },
) {
  const pool = existing.map(toDuplicateCandidate);
  return result.candidates.map((c: ImportCandidate, position) => {
    const dup = findDuplicate(
      { title: c.title, instructions: c.originalInstructions || null, subjectId: c.subjectId, dueDate: c.dueDate, contentHash: contentHash({ title: c.title, instructions: c.originalInstructions || null, subjectId: c.subjectId, dueDate: c.dueDate }) },
      pool,
    );
    const isTask = c.kind === "homework" || c.kind === "assessment";
    const confidence = typeof c.confidence === "number" ? Math.min(1, Math.max(0, c.confidence)) : null;
    return {
      user_id: ctx.userId,
      batch_id: ctx.batchId,
      position,
      status: "pending" as const,
      extracted: c as unknown as Json,
      title: c.title.slice(0, 300),
      subject_name: c.subject?.slice(0, 120) ?? null,
      subject_id: c.subjectId,
      task_type: (c.taskType ?? null) as TaskType | null,
      due_date: c.dueDate,
      due_time: c.dueTime,
      estimated_minutes: c.estimatedMinutes,
      original_instructions: c.originalInstructions || null,
      confidence,
      field_confidence: { uncertain: c.uncertainFields, sourceLocation: c.sourceLocation, instructionsVerbatim: c.instructionsVerbatim, kind: c.kind } as unknown as Json,
      duplicate_of_task_id: dup.isDuplicate ? dup.matchedTaskId : null,
      duplicate_score: dup.matchedTaskId ? Math.min(1, Math.max(0, dup.score)) : null,
      missing_fields: c.missingFields,
      // Pre-select real tasks that are not duplicates; the student decides in the review screen.
      selected: isTask && !dup.isDuplicate,
    };
  });
}

export async function createImport(deps: ImportDeps, input: CreateImportInput): Promise<{ batch: ImportBatchRow; candidates: ImportCandidateRow[]; reused: boolean }> {
  const { db, userId } = deps;
  const source = sourceOf(input.kind);
  let bytesForHash: Uint8Array;
  if (input.kind === "text") {
    const v = validateImportText(input.text ?? "");
    if (!v.ok) throw new ApiError("validation_failed", "The text cannot be imported.", { details: { messageKey: v.error.key, params: v.error.params ?? {} } });
    bytesForHash = new TextEncoder().encode((input.text ?? "").trim());
  } else {
    const files = input.files ?? [];
    const v = validateImportFiles(
      source,
      files.map((f) => ({ name: f.name, mimeType: f.type, sizeBytes: f.bytes.length })),
      files.map((f) => f.bytes.slice(0, 64)),
    );
    if (!v.ok) throw new ApiError("validation_failed", "The files cannot be imported.", { details: { messageKey: v.error.key, params: v.error.params ?? {} } });
    // Binary types must be proven by their magic bytes: a file that merely *declares* image/png or
    // application/pdf (e.g. HTML renamed to .png) is rejected instead of stored under that type.
    for (const f of files) {
      if (BINARY_IMPORT_TYPES.has(f.type) && !sniffMimeType(f.bytes.slice(0, 64))) {
        throw new ApiError("validation_failed", "The files cannot be imported.", { details: { messageKey: "import.errors.unsupportedType", params: { name: safeName(f.name) } } });
      }
    }
    if (input.kind === "pdf" && !input.extractedText?.trim()) {
      throw new ApiError("unavailable", "This PDF has no readable text (it may be a scan). Import screenshots of the pages instead.", { details: { messageKey: "import.errors.pdfUnavailable" } });
    }
    if (!deps.provider && input.kind !== "pdf") {
      throw new ApiError("requires_configuration", "Image and PDF import need the AI provider (OPENAI_API_KEY). Paste the text instead.", { details: { messageKey: "import.errors.aiRequired" } });
    }
    bytesForHash = concat(files.map((f) => f.bytes));
  }
  const hash = await sha256HexBytes(bytesForHash);

  // Re-import of identical content: reuse the open/confirmed batch.
  const prior = (await db.from("import_batches").select("*").eq("user_id", userId).eq("content_hash", hash).in("status", ["review", "confirmed"]).order("created_at", { ascending: false }).limit(1).maybeSingle()).data as ImportBatchRow | null;
  if (prior) return { batch: prior, candidates: await listCandidates(db, userId, prior.id), reused: true };

  const batchId = crypto.randomUUID();
  const paths = (input.files ?? []).map((f, i) => `${userId}/${batchId}/${i + 1}-${safeName(f.name)}`);
  const batch = unwrap(
    await db
      .from("import_batches")
      .insert({
        id: batchId,
        kind: input.kind,
        status: "processing",
        content_hash: hash,
        storage_paths: paths,
        text_length: input.text?.length ?? null,
        retain_upload: input.retainUpload === true,
        title: input.kind === "text" ? (input.text ?? "").trim().slice(0, 60) : (input.files?.[0]?.name ?? "").slice(0, 200) || null,
      })
      .select("*")
      .single(),
    "imports.create",
  ) as ImportBatchRow;

  try {
    for (let i = 0; i < paths.length; i++) {
      const f = input.files![i]!;
      const type = sniffMimeType(f.bytes.slice(0, 64)) ?? f.type;
      const up = await db.storage.from("imports").upload(paths[i]!, f.bytes, { contentType: type, upsert: false });
      if (up.error) throw new ApiError("internal", "Could not store the upload.");
    }

    const subjects = unwrap(await db.from("subjects").select("id, name").eq("user_id", userId).is("deleted_at", null), "imports.subjects") as KnownSubject[];
    const resolveDate = (text: string) => resolveFirstDate(text, { now: deps.now, timezone: deps.timezone })?.date ?? null;
    let result: ExtractFromImportResult;
    const textInput = input.kind === "pdf" ? (input.extractedText ?? "").slice(0, 50_000) : input.text;
    const textLike = input.kind === "text" || input.kind === "pdf";
    if (deps.provider) {
      await deps.beforeAiExtraction?.();
      const images =
        textLike
          ? []
          : await Promise.all(
              paths.map(async (p, i) => {
                const signed = await db.storage.from("imports").createSignedUrl(p, 600);
                return signed.data ? { url: signed.data.signedUrl, mimeType: input.files![i]!.type } : { base64: Buffer.from(input.files![i]!.bytes).toString("base64"), mimeType: input.files![i]!.type };
              }),
            );
      try {
        result = await extractFromImport({
          provider: deps.provider,
          ...(textLike ? { text: textInput } : { images }),
          now: deps.now,
          timezone: deps.timezone,
          locale: deps.locale,
          knownSubjects: subjects,
          resolveDate,
        });
      } catch (error) {
        // Pasted text still has a deterministic path when the AI provider fails; images do not.
        if (!textLike) throw error;
        result = await extractFromTextWithoutAi(textInput ?? "", { now: deps.now, timezone: deps.timezone, locale: deps.locale, knownSubjects: subjects });
      }
      if (result.source === "ai") await deps.afterAiExtraction?.(result.usage ? { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens } : null);
    } else {
      result = await extractFromTextWithoutAi(textInput ?? "", { now: deps.now, timezone: deps.timezone, locale: deps.locale, knownSubjects: subjects });
    }

    const existing = unwrap(await db.from("tasks").select("*").eq("user_id", userId).is("deleted_at", null).in("status", ["todo", "in_progress", "completed"]), "imports.tasks") as TaskRow[];
    const rows = buildCandidateRows(result, existing, { userId, batchId });
    const candidates = rows.length ? (unwrap(await db.from("import_candidates").insert(rows).select("*"), "imports.insertCandidates") as ImportCandidateRow[]) : [];
    const updated = unwrap(
      await db
        .from("import_batches")
        .update({
          status: "review",
          candidate_count: candidates.length,
          processed_at: deps.now.toISOString(),
          model: result.model,
          extracted: { documentType: result.documentType, detectedLanguage: result.detectedLanguage, warnings: result.warnings, notices: result.notices, source: result.source, containsInstructionsToAi: result.containsInstructionsToAi } as unknown as Json,
        })
        .eq("id", batchId)
        .eq("user_id", userId)
        .select("*")
        .single(),
      "imports.review",
    ) as ImportBatchRow;
    return { batch: updated, candidates: candidates.sort((a, b) => a.position - b.position), reused: false };
  } catch (error) {
    await db.from("import_batches").update({ status: "failed", error: error instanceof Error ? error.message.slice(0, 500) : "failed" }).eq("id", batchId).eq("user_id", userId);
    if (paths.length && !input.retainUpload) await db.storage.from("imports").remove(paths);
    throw error;
  }
}

export async function getImport(db: SylloClient, userId: string, id: string) {
  const batch = (await db.from("import_batches").select("*").eq("id", id).eq("user_id", userId).maybeSingle()).data as ImportBatchRow | null;
  if (!batch) throw new ApiError("not_found", "Import not found.");
  return { batch, candidates: await listCandidates(db, userId, id) };
}

export interface CandidateDecision {
  id: string;
  selected: boolean;
  edits?: {
    title?: string;
    subjectId?: string | null;
    taskType?: TaskType;
    dueDate?: string | null;
    dueTime?: string | null;
    estimatedMinutes?: number | null;
    notes?: string | null;
  };
  mergeIntoTaskId?: string;
}

async function deleteUploads(db: SylloClient, userId: string, batch: ImportBatchRow, now: Date) {
  if (batch.retain_upload || !batch.storage_paths.length || batch.original_deleted_at) return;
  await db.storage.from("imports").remove(batch.storage_paths);
  await db.from("import_batches").update({ original_deleted_at: now.toISOString() }).eq("id", batch.id).eq("user_id", userId);
}

/** Fields a merge may fill on an existing task (never ones the student edited: locked_fields). */
const MERGEABLE: ReadonlyArray<[keyof TaskUpdate, keyof ImportCandidateRow]> = [
  ["title", "title"],
  ["subject_id", "subject_id"],
  ["task_type", "task_type"],
  ["due_date", "due_date"],
  ["due_time", "due_time"],
  ["estimated_minutes", "estimated_minutes"],
];

export async function confirmImport(db: SylloClient, userId: string, batchId: string, decisions: readonly CandidateDecision[], now = new Date()) {
  const { batch, candidates } = await getImport(db, userId, batchId);
  if (batch.status === "cancelled" || batch.status === "failed") throw new ApiError("conflict", "This import can no longer be confirmed.");
  const byId = new Map(candidates.map((c) => [c.id, c] as const));
  for (const d of decisions) if (!byId.has(d.id)) throw new ApiError("validation_failed", "Unknown candidate.", { details: { candidateId: d.id } });
  const created: string[] = [];
  const merged: string[] = [];
  const skipped: string[] = [];

  for (const c of candidates) {
    const d = decisions.find((x) => x.id === c.id) ?? { id: c.id, selected: false };
    if (c.confirmed_task_id) {
      // Already processed (retry of a confirm): idempotent.
      (c.status === "merged" ? merged : created).push(c.confirmed_task_id);
      continue;
    }
    if (!d.selected) {
      await db.from("import_candidates").update({ status: "skipped", selected: false }).eq("id", c.id).eq("user_id", userId);
      skipped.push(c.id);
      continue;
    }
    const e = d.edits ?? {};
    if (e.subjectId) {
      const s = (await db.from("subjects").select("id").eq("id", e.subjectId).eq("user_id", userId).maybeSingle()).data;
      if (!s) throw new ApiError("validation_failed", "Unknown subject.", { details: { candidateId: c.id } });
    }
    const values = {
      title: (e.title ?? c.title ?? "").trim().slice(0, 300) || "—",
      subject_id: e.subjectId !== undefined ? e.subjectId : c.subject_id,
      task_type: (e.taskType ?? c.task_type ?? "homework") as TaskType,
      due_date: e.dueDate !== undefined ? e.dueDate : c.due_date,
      due_time: e.dueTime !== undefined ? e.dueTime : c.due_time,
      estimated_minutes: e.estimatedMinutes !== undefined ? e.estimatedMinutes : c.estimated_minutes,
    };
    if (!values.due_date) values.due_time = null;

    if (d.mergeIntoTaskId) {
      const task = (await db.from("tasks").select("*").eq("id", d.mergeIntoTaskId).eq("user_id", userId).is("deleted_at", null).maybeSingle()).data as TaskRow | null;
      if (!task) throw new ApiError("not_found", "The task to merge into was not found.");
      const locked = new Set(task.locked_fields);
      const patch: TaskUpdate = {};
      for (const [field] of MERGEABLE) {
        const v = (values as Record<string, unknown>)[field as string];
        if (!locked.has(field as string) && v !== null && v !== undefined && (task as Record<string, unknown>)[field as string] !== v) (patch as Record<string, unknown>)[field as string] = v;
      }
      if (!task.original_instructions && c.original_instructions) patch.original_instructions = c.original_instructions;
      if (Object.keys(patch).length) {
        const { error } = await db.from("tasks").update(patch).eq("id", task.id).eq("user_id", userId);
        if (error) throw new ApiError("internal", "Could not merge into the task.");
      }
      await db.from("import_candidates").update({ status: "merged", confirmed_task_id: task.id }).eq("id", c.id).eq("user_id", userId);
      merged.push(task.id);
      continue;
    }

    // idempotency_key = candidate id: a retried confirm returns the same task.
    const task = await createTask(db, {
      ...values,
      original_instructions: c.original_instructions,
      notes: e.notes ?? null,
      source: taskSourceOf(batch.kind),
      source_external_id: `${batch.id}:${c.position}`,
      idempotency_key: c.id,
    });
    await db.from("import_candidates").update({ status: "confirmed", confirmed_task_id: task.id, selected: true }).eq("id", c.id).eq("user_id", userId);
    created.push(task.id);
  }

  await db.from("import_batches").update({ status: "confirmed", confirmed_at: batch.confirmed_at ?? now.toISOString() }).eq("id", batchId).eq("user_id", userId);
  await deleteUploads(db, userId, batch, now);
  return { created, merged, skipped };
}

export async function cancelImport(db: SylloClient, userId: string, batchId: string, now = new Date()) {
  const { batch } = await getImport(db, userId, batchId);
  if (batch.status === "confirmed") throw new ApiError("conflict", "A confirmed import cannot be cancelled.");
  await db.from("import_candidates").update({ status: "skipped" }).eq("batch_id", batchId).eq("user_id", userId).eq("status", "pending");
  await db.from("import_batches").update({ status: "cancelled" }).eq("id", batchId).eq("user_id", userId);
  await deleteUploads(db, userId, { ...batch, retain_upload: false }, now);
  return { cancelled: true };
}
