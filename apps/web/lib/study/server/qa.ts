import "server-only";

import { prepareUntrusted, redactPii, UNTRUSTED_DATA_POLICY, type AiProvider } from "@syllo/ai";
import type { SylloClient } from "@syllo/database";
import { z } from "zod";

export interface RetrievedChunk {
  ref: number;
  id: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number | null;
  chunkIndex: number;
  content: string;
}

/** Words of the question for an OR full-text query ('simple' config, so exact words). */
export function questionTerms(question: string): string[] {
  const words = question
    .toLowerCase()
    .normalize("NFC")
    .match(/[\p{L}\p{N}]{3,}/gu);
  return [...new Set(words ?? [])].slice(0, 12);
}

/**
 * Retrieves the student's own chunks for a question: full-text hits first (restricted to the
 * selected documents when given), then the beginning of the selected documents as context.
 * RLS guarantees only the caller's rows are visible.
 */
export async function retrieveChunks(db: SylloClient, question: string, documentIds: readonly string[], limit = 12): Promise<RetrievedChunk[]> {
  const terms = questionTerms(question);
  const select = "id, document_id, chunk_index, page_number, content, document:documents!inner(id, title, deleted_at)";
  const found = new Map<string, RetrievedChunk>();
  const add = (rows: unknown[] | null) => {
    for (const raw of rows ?? []) {
      const r = raw as { id: string; document_id: string; chunk_index: number; page_number: number | null; content: string; document: { title: string } | null };
      if (found.has(r.id) || found.size >= limit) continue;
      found.set(r.id, { ref: 0, id: r.id, documentId: r.document_id, documentTitle: r.document?.title ?? "", pageNumber: r.page_number, chunkIndex: r.chunk_index, content: r.content });
    }
  };
  if (terms.length) {
    let q = db.from("document_chunks").select(select).is("document.deleted_at", null).textSearch("search_vector", terms.join(" or "), { config: "simple", type: "websearch" });
    if (documentIds.length) q = q.in("document_id", [...documentIds]);
    const { data } = await q.limit(limit);
    add(data);
  }
  if (found.size < Math.min(limit, 6) && documentIds.length) {
    const { data } = await db.from("document_chunks").select(select).is("document.deleted_at", null).in("document_id", [...documentIds]).order("chunk_index").limit(limit);
    add(data);
  }
  return [...found.values()]
    .sort((a, b) => (a.documentId === b.documentId ? a.chunkIndex - b.chunkIndex : a.documentTitle.localeCompare(b.documentTitle)))
    .map((c, i) => ({ ...c, ref: i + 1 }));
}

const answerSchema = z.object({
  answer: z.string(),
  /** False when the material does not contain the answer. */
  answeredFromMaterial: z.boolean(),
  citations: z.array(z.object({ ref: z.number().int().min(1), quote: z.string() })),
  language: z.enum(["lv", "en"]),
});

export interface QaAnswer {
  answer: string;
  answeredFromMaterial: boolean;
  citations: { ref: number; chunkId: string; documentId: string; documentTitle: string; pageNumber: number | null; quote: string }[];
}

export async function answerFromChunks(provider: AiProvider, input: { question: string; chunks: readonly RetrievedChunk[]; locale: "en" | "lv"; subjectName?: string | null }) {
  const material = input.chunks
    .map((c) => `[[${c.ref}]] (${c.documentTitle.slice(0, 80)}${c.pageNumber ? `, page ${c.pageNumber}` : ""})\n${c.content}`)
    .join("\n\n");
  const system = [
    "You are Werloo's study assistant. Answer the student's question using ONLY the numbered excerpts from the student's own study materials.",
    input.locale === "lv" ? "Answer in Latvian (latviešu valoda)." : "Answer in English.",
    "Cite every claim with the excerpt numbers in `citations` (ref = the number in [[n]]) and a short exact quote from that excerpt.",
    "If the excerpts do not contain the answer, say so plainly, set answeredFromMaterial=false and do not use outside knowledge.",
    "Keep it clear and concise for a secondary-school student.",
    UNTRUSTED_DATA_POLICY,
  ].join("\n");
  const res = await provider.generateStructured(answerSchema, {
    name: "document_answer",
    system,
    user: `Student's question: ${redactPii(input.question).text}\n\n${prepareUntrusted(material, "study material excerpts", { maxChars: 30_000 })}`,
    maxOutputTokens: 2500,
  });
  const byRef = new Map(input.chunks.map((c) => [c.ref, c]));
  const citations: QaAnswer["citations"] = [];
  for (const c of res.data.citations) {
    const chunk = byRef.get(c.ref);
    if (!chunk || citations.some((x) => x.ref === c.ref)) continue; // drop invented references
    citations.push({ ref: c.ref, chunkId: chunk.id, documentId: chunk.documentId, documentTitle: chunk.documentTitle, pageNumber: chunk.pageNumber, quote: c.quote.slice(0, 300) });
  }
  const result: QaAnswer = { answer: res.data.answer, answeredFromMaterial: res.data.answeredFromMaterial && citations.length > 0, citations };
  return { result, usage: res.usage };
}

const evaluationSchema = z.object({
  score: z.number().min(0).max(1),
  verdict: z.enum(["correct", "partially_correct", "incorrect"]),
  feedback: z.string(),
  missingPoints: z.array(z.string()),
  language: z.enum(["lv", "en"]),
});
export type OpenAnswerEvaluation = z.infer<typeof evaluationSchema>;

export async function evaluateOpenAnswer(
  provider: AiProvider,
  input: { prompt: string; rubric: readonly string[]; sampleAnswer: string | null; answer: string; locale: "en" | "lv" },
) {
  const system = [
    "You are Werloo's study assistant. Evaluate a student's answer to a practice question against the rubric.",
    input.locale === "lv" ? "Write the feedback in Latvian (latviešu valoda)." : "Write the feedback in English.",
    "score: 0..1 = share of rubric criteria met. Be fair, specific and encouraging; never shame. List missing points briefly.",
    UNTRUSTED_DATA_POLICY,
  ].join("\n");
  const user = [
    `Question: ${redactPii(input.prompt).text}`,
    `Rubric:\n${input.rubric.map((r) => `- ${r}`).join("\n")}`,
    input.sampleAnswer ? `Sample answer: ${input.sampleAnswer}` : "",
    prepareUntrusted(input.answer, "student answer", { maxChars: 6000 }),
  ]
    .filter(Boolean)
    .join("\n\n");
  const res = await provider.generateStructured(evaluationSchema, { name: "open_answer_evaluation", system, user, maxOutputTokens: 1200 });
  return { result: res.data, usage: res.usage };
}
