import { requireEntitlement } from "@syllo/api/server";
import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { withAi } from "@/lib/study/server/ai";
import { answerFromChunks, retrieveChunks } from "@/lib/study/server/qa";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z.object({
  question: z.string().trim().min(3).max(1000),
  documentIds: z.array(z.uuid()).max(20).default([]),
  locale: z.enum(["en", "lv"]).optional(),
});

/** Q&A restricted to the student's own document chunks, with validated citations. */
export const POST = createHandler({
  name: "documents.ask",
  auth: "user",
  schema: body,
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    await requireEntitlement({ user, supabase }, "documents.analysis");
    const chunks = await retrieveChunks(supabase, input.question, input.documentIds);
    if (chunks.length === 0) {
      throw new ApiError("validation_failed", "No matching text in your materials.", { details: { reason: "no_material" } });
    }
    return withAi({ user, supabase }, { counter: "message", kind: "chat_message", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const { result, usage } = await answerFromChunks(ai.provider, { question: input.question, chunks, locale: ai.locale });
      return { result: { ...result, aiGenerated: true, sourcesSearched: chunks.length }, usage };
    });
  },
});
