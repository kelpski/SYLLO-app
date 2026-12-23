import { searchDocumentChunks, searchDocuments } from "@syllo/database";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

const query = z.object({ q: z.string().trim().min(1).max(200), limit: z.coerce.number().int().min(1).max(50).default(20) });

/** Full-text search over the student's document titles and extracted text (page-level hits). */
export const GET = createHandler({
  name: "documents.search",
  auth: "user",
  schema: query,
  rateLimit: { limit: 120, windowMs: 60_000 },
  handler: async ({ input, supabase }) => {
    const [documents, chunks] = await Promise.all([searchDocuments(supabase, input.q, input.limit), searchDocumentChunks(supabase, input.q, input.limit)]);
    return {
      documents: documents.map((d) => ({ id: d.id, title: d.title, subjectId: d.subject_id, kind: d.kind })),
      hits: chunks.map((c) => ({ chunkId: c.id, documentId: c.document_id, title: c.document?.title ?? "", pageNumber: c.page_number, content: c.content.slice(0, 400) })),
    };
  },
});
