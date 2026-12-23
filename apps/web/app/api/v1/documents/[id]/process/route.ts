import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { processDocument } from "@/lib/study/server/extract";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const params = z.object({ id: z.uuid() });

/** Extracts the uploaded file's text into page-numbered chunks (idempotent; re-run to refresh). */
export const POST = createHandler({
  name: "documents.process",
  auth: "user",
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ params: raw, user, supabase }) => {
    const { id } = params.parse(raw);
    return processDocument({ user: user as never, supabase }, id);
  },
});
