import type {
  ImportBatchInsert,
  ImportBatchRow,
  ImportBatchUpdate,
  ImportCandidateRow,
  ImportCandidateUpdate,
  SylloClient,
} from "../client";
import { unwrap, unwrapMaybe } from "../errors";

export async function createImportBatch(client: SylloClient, input: ImportBatchInsert): Promise<ImportBatchRow> {
  return unwrap(await client.from("import_batches").insert(input).select("*").single(), "imports.createBatch");
}

export async function listImportBatches(client: SylloClient, options: { limit?: number } = {}): Promise<ImportBatchRow[]> {
  return unwrap(
    await client.from("import_batches").select("*").order("created_at", { ascending: false }).limit(options.limit ?? 50),
    "imports.listBatches",
  );
}

export type ImportBatchWithCandidates = ImportBatchRow & { import_candidates: ImportCandidateRow[] };

export async function getImportBatch(client: SylloClient, id: string): Promise<ImportBatchWithCandidates> {
  const result = await client
    .from("import_batches")
    .select("*, import_candidates(*)")
    .eq("id", id)
    .order("position", { referencedTable: "import_candidates", ascending: true })
    .single();
  return unwrap(result, "imports.getBatch") as ImportBatchWithCandidates;
}

/** Most recent earlier import of identical content (sha256 hex), to warn about re-imports. */
export async function findImportByContentHash(client: SylloClient, contentHash: string): Promise<ImportBatchRow | null> {
  return unwrapMaybe(
    await client
      .from("import_batches")
      .select("*")
      .eq("content_hash", contentHash)
      .neq("status", "cancelled")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "imports.findByHash",
  );
}

export async function updateImportBatch(client: SylloClient, id: string, patch: ImportBatchUpdate): Promise<ImportBatchRow> {
  return unwrap(await client.from("import_batches").update(patch).eq("id", id).select("*").single(), "imports.updateBatch");
}

export function cancelImportBatch(client: SylloClient, id: string): Promise<ImportBatchRow> {
  return updateImportBatch(client, id, { status: "cancelled" });
}

export async function listImportCandidates(client: SylloClient, batchId: string): Promise<ImportCandidateRow[]> {
  return unwrap(
    await client.from("import_candidates").select("*").eq("batch_id", batchId).order("position"),
    "imports.listCandidates",
  );
}

export async function updateImportCandidate(
  client: SylloClient,
  id: string,
  patch: ImportCandidateUpdate,
): Promise<ImportCandidateRow> {
  return unwrap(
    await client.from("import_candidates").update(patch).eq("id", id).select("*").single(),
    "imports.updateCandidate",
  );
}

export async function setImportCandidatesSelected(
  client: SylloClient,
  batchId: string,
  candidateIds: readonly string[],
  selected: boolean,
): Promise<ImportCandidateRow[]> {
  if (candidateIds.length === 0) return [];
  return unwrap(
    await client
      .from("import_candidates")
      .update({ selected })
      .eq("batch_id", batchId)
      .in("id", [...candidateIds])
      .select("*"),
    "imports.selectCandidates",
  );
}
