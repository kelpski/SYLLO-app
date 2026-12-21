import type { AiConversationInsert, AiConversationRow, AiMessageRow, SylloClient } from "../client";
import { assertOk, unwrap } from "../errors";

export async function listAiConversations(
  client: SylloClient,
  options: { includeArchived?: boolean; limit?: number } = {},
): Promise<AiConversationRow[]> {
  let query = client.from("ai_conversations").select("*").is("deleted_at", null);
  if (!options.includeArchived) query = query.is("archived_at", null);
  return unwrap(
    await query
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(options.limit ?? 50),
    "ai.listConversations",
  );
}

export async function createAiConversation(client: SylloClient, input: AiConversationInsert = {}): Promise<AiConversationRow> {
  return unwrap(await client.from("ai_conversations").insert(input).select("*").single(), "ai.createConversation");
}

export async function renameAiConversation(client: SylloClient, id: string, title: string): Promise<AiConversationRow> {
  return unwrap(
    await client.from("ai_conversations").update({ title }).eq("id", id).select("*").single(),
    "ai.renameConversation",
  );
}

export async function archiveAiConversation(client: SylloClient, id: string, archived = true): Promise<AiConversationRow> {
  return unwrap(
    await client
      .from("ai_conversations")
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .eq("id", id)
      .select("*")
      .single(),
    "ai.archiveConversation",
  );
}

export async function softDeleteAiConversation(client: SylloClient, id: string): Promise<AiConversationRow> {
  return unwrap(
    await client.from("ai_conversations").update({ deleted_at: new Date().toISOString() }).eq("id", id).select("*").single(),
    "ai.deleteConversation",
  );
}

/** Messages are written by the server (service role); clients read and may delete them. */
export async function listAiMessages(client: SylloClient, conversationId: string, limit = 200): Promise<AiMessageRow[]> {
  return unwrap(
    await client
      .from("ai_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(limit),
    "ai.listMessages",
  );
}

export async function deleteAiMessage(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("ai_messages").delete().eq("id", id), "ai.deleteMessage");
}
