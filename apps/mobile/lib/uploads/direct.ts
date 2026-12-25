/**
 * Direct upload: ask `/uploads` for a ticket, then put the bytes straight into private Storage
 * with the signed token (no Werloo server in the data path). Returns the `storagePath` to send.
 */
import { File } from "expo-file-system";

import { api, ApiError } from "../api";
import { requireSupabase } from "../supabase";
import { parseTicket, type UploadPurpose } from "./plan";

export interface LocalFile {
  uri: string;
  name: string;
  mimeType: string;
}

export function localFileSize(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

export async function uploadDirect(purpose: UploadPurpose, file: LocalFile): Promise<{ storagePath: string; mimeType: string }> {
  const f = new File(file.uri);
  const bytes = await f.bytes();
  const ticket = parseTicket(await api.post<unknown>("/uploads", { purpose, fileName: file.name.slice(0, 255) || "upload", mimeType: file.mimeType, size: bytes.byteLength }));
  const { error } = await requireSupabase().storage.from(ticket.bucket).uploadToSignedUrl(ticket.path, ticket.token, bytes, { contentType: ticket.contentType });
  if (error) throw new ApiError("unavailable", "The file could not be uploaded.", null, { reason: "storage_upload_failed" });
  return { storagePath: ticket.storagePath, mimeType: ticket.contentType };
}
