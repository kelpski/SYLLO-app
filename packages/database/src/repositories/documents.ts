import type { DocumentChunkRow, DocumentInsert, DocumentRow, DocumentUpdate, SylloClient } from "../client";
import { unwrap } from "../errors";

export async function listDocuments(
  client: SylloClient,
  options: { folderId?: string | null; subjectId?: string; limit?: number } = {},
): Promise<DocumentRow[]> {
  let query = client.from("documents").select("*").is("deleted_at", null);
  if (options.folderId === null) query = query.is("folder_id", null);
  else if (options.folderId) query = query.eq("folder_id", options.folderId);
  if (options.subjectId) query = query.eq("subject_id", options.subjectId);
  return unwrap(await query.order("created_at", { ascending: false }).limit(options.limit ?? 200), "documents.list");
}

export async function getDocument(client: SylloClient, id: string): Promise<DocumentRow> {
  return unwrap(await client.from("documents").select("*").eq("id", id).single(), "documents.get");
}

export async function createDocument(client: SylloClient, input: DocumentInsert): Promise<DocumentRow> {
  return unwrap(await client.from("documents").insert(input).select("*").single(), "documents.create");
}

export async function updateDocument(client: SylloClient, id: string, patch: DocumentUpdate): Promise<DocumentRow> {
  return unwrap(await client.from("documents").update(patch).eq("id", id).select("*").single(), "documents.update");
}

export function softDeleteDocument(client: SylloClient, id: string): Promise<DocumentRow> {
  return updateDocument(client, id, { deleted_at: new Date().toISOString() });
}

/**
 * Full-text search over document titles/descriptions ('simple' config, so Latvian
 * words match exactly; websearch syntax: quotes, OR, -exclude).
 */
export async function searchDocuments(client: SylloClient, query: string, limit = 20): Promise<DocumentRow[]> {
  const q = query.trim();
  if (!q) return [];
  return unwrap(
    await client
      .from("documents")
      .select("*")
      .is("deleted_at", null)
      .textSearch("search_vector", q, { config: "simple", type: "websearch" })
      .limit(limit),
    "documents.search",
  );
}

export type DocumentChunkHit = Omit<DocumentChunkRow, "embedding" | "search_vector"> & {
  document: Pick<DocumentRow, "id" | "title" | "subject_id" | "deleted_at"> | null;
};

/** Full-text search inside document contents (page-level hits). */
export async function searchDocumentChunks(client: SylloClient, query: string, limit = 20): Promise<DocumentChunkHit[]> {
  const q = query.trim();
  if (!q) return [];
  const result = await client
    .from("document_chunks")
    .select(
      "id, user_id, document_id, chunk_index, page_number, content, token_count, created_at, document:documents!inner(id, title, subject_id, deleted_at)",
    )
    .is("document.deleted_at", null)
    .textSearch("search_vector", q, { config: "simple", type: "websearch" })
    .limit(limit);
  return unwrap(result, "documents.searchChunks") as DocumentChunkHit[];
}
