import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Messages of one conversation (server-written table, read through the service role after an ownership check). */
export const GET = createHandler({
  name: "ai.conversations.get",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => {
    const { data: conversation } = await supabase.from("ai_conversations").select("id, title, last_message_at, created_at").eq("id", String(params.id)).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
    if (!conversation) throw new ApiError("not_found", "Conversation not found.");
    const reader = getSupabaseAdminClient() ?? supabase;
    const { data } = await reader.from("ai_messages").select("id, role, content, created_at").eq("conversation_id", conversation.id).eq("user_id", user.id).in("role", ["user", "assistant"]).order("created_at").limit(200);
    return { conversation, messages: data ?? [] };
  },
});

export const PATCH = createHandler({
  name: "ai.conversations.rename",
  auth: "user",
  schema: z.object({ title: z.string().trim().min(1).max(120) }),
  handler: async ({ input, user, supabase, params }) => {
    const { data } = await supabase.from("ai_conversations").update({ title: input.title }).eq("id", String(params.id)).eq("user_id", user.id).is("deleted_at", null).select("id, title").maybeSingle();
    if (!data) throw new ApiError("not_found", "Conversation not found.");
    return { conversation: data };
  },
});

export const DELETE = createHandler({
  name: "ai.conversations.delete",
  auth: "user",
  input: "none",
  handler: async ({ user, supabase, params }) => {
    const { data } = await supabase.from("ai_conversations").update({ deleted_at: new Date().toISOString() }).eq("id", String(params.id)).eq("user_id", user.id).is("deleted_at", null).select("id").maybeSingle();
    if (!data) throw new ApiError("not_found", "Conversation not found.");
    return { deleted: true };
  },
});
