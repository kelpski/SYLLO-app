import { requireEntitlement } from "@syllo/api/server";
import { summariseDocument } from "@syllo/ai";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { withAi } from "@/lib/study/server/ai";
import { loadDocumentMaterial, subjectName } from "@/lib/study/server/material";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const params = z.object({ id: z.uuid() });
const body = z.object({ locale: z.enum(["en", "lv"]).optional() });

/** AI summary + key concepts with page references, built only from the document's own text. */
export const POST = createHandler({
  name: "documents.summary",
  auth: "user",
  schema: body,
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ params: raw, input, user, supabase, logger }) => {
    await requireEntitlement({ user, supabase }, "documents.analysis");
    const { id } = params.parse(raw);
    const material = await loadDocumentMaterial(supabase, id);
    const subject = await subjectName(supabase, material.subjectId);
    return withAi({ user, supabase }, { counter: "generation", kind: "summary", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const res = await summariseDocument(ai.provider, {
        now: ai.now,
        timezone: ai.timezone,
        locale: ai.locale,
        subjectName: subject,
        gradeLabel: ai.gradeLabel,
        material: material.text,
        materialLabel: material.title,
      });
      // Keep only page references that exist in this document.
      const valid = (p: number) => material.pageNumbers.has(p);
      const data = {
        ...res.data,
        keyConcepts: res.data.keyConcepts.map((k) => ({ ...k, pageRefs: k.pageRefs.filter(valid) })),
        sections: res.data.sections.map((s) => ({ ...s, pageRefs: s.pageRefs.filter(valid) })),
        definitions: res.data.definitions.map((d) => ({ ...d, pageRef: d.pageRef !== null && valid(d.pageRef) ? d.pageRef : null })),
      };
      const generatedAt = new Date().toISOString();
      // Cache on the document (RLS: the student's own row) so every device sees the same summary.
      const { error } = await supabase
        .from("documents")
        .update({ ai_summary: { summary: data, truncated: material.truncated, model: res.model, aiGenerated: true }, ai_summary_locale: ai.locale, ai_summary_generated_at: generatedAt })
        .eq("id", id);
      if (error) logger.warn("summary cache write failed", { code: error.code });
      return { result: { summary: data, aiGenerated: true, model: res.model, truncated: material.truncated, generatedAt, saved: !error }, usage: res.usage };
    });
  },
});
