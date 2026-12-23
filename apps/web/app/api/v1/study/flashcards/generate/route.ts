import { requireEntitlement } from "@syllo/api/server";
import { generateFlashcards } from "@syllo/ai";
import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { withAi } from "@/lib/study/server/ai";
import { loadDocumentMaterial, loadTaskMaterial, subjectName } from "@/lib/study/server/material";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z
  .object({
    topic: z.string().trim().max(500).optional(),
    taskId: z.uuid().optional(),
    documentId: z.uuid().optional(),
    subjectId: z.uuid().optional(),
    count: z.number().int().min(1).max(40).default(12),
    locale: z.enum(["en", "lv"]).optional(),
  })
  .refine((b) => Boolean(b.topic || b.taskId || b.documentId), { message: "Give a topic, task or document." });

/**
 * Generates flashcards from a topic, an assignment or a document. Returns a PREVIEW only: the
 * student picks which AI-generated cards to save.
 */
export const POST = createHandler({
  name: "study.flashcards.generate",
  auth: "user",
  schema: body,
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    // Cards from a document are document analysis; large decks are advanced flashcards (Pro).
    if (input.documentId) await requireEntitlement({ user, supabase }, "documents.analysis");
    if (input.count > 20) await requireEntitlement({ user, supabase }, "flashcards.advanced");
    let material: string | null = null;
    let label = "study material";
    let subjectId = input.subjectId ?? null;
    if (input.documentId) {
      const m = await loadDocumentMaterial(supabase, input.documentId, 24_000);
      material = m.text;
      label = m.title;
      subjectId ??= m.subjectId;
    } else if (input.taskId) {
      const { task, material: text } = await loadTaskMaterial(supabase, input.taskId);
      material = text;
      label = "assignment";
      subjectId ??= task.subject_id;
    }
    if (!material && !input.topic) throw new ApiError("validation_failed", "Nothing to generate from.");
    const subject = await subjectName(supabase, subjectId);
    return withAi({ user, supabase }, { counter: "generation", kind: "flashcard_generation", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const res = await generateFlashcards(ai.provider, {
        now: ai.now,
        timezone: ai.timezone,
        locale: ai.locale,
        subjectName: subject,
        gradeLabel: ai.gradeLabel,
        ...(input.topic ? { topics: [input.topic] } : {}),
        material,
        materialLabel: label,
        maxCards: input.count,
      });
      return { result: { cards: res.data.cards, subjectId, aiGenerated: true, model: res.model }, usage: res.usage };
    });
  },
});
