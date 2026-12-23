import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

/** The student's conversations, newest first. `?search=` filters by title. */
export const GET = createHandler({
  name: "ai.conversations.list",
  auth: "user",
  schema: z.object({ search: z.string().trim().max(100).optional() }),
  handler: async ({ input, user, supabase }) => {
    let q = supabase.from("ai_conversations").select("id, title, last_message_at, created_at").eq("user_id", user.id).is("deleted_at", null).order("last_message_at", { ascending: false, nullsFirst: false }).limit(100);
    if (input.search) q = q.ilike("title", `%${input.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
    const { data, error } = await q;
    if (error) throw error;
    return { conversations: data ?? [] };
  },
});
