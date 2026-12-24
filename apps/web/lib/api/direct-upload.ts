"use client";

import type { SylloClient } from "@syllo/database";
import { api } from "./client";

/** Above this total, files go to Storage directly (serverless request bodies are capped ≈4.5 MB). */
export const DIRECT_UPLOAD_THRESHOLD_BYTES = 3.5 * 1024 * 1024;

export type UploadPurpose = "import" | "chat_image" | "document" | "attachment";

interface UploadTicket {
  bucket: string;
  path: string;
  storagePath: string;
  token: string;
  contentType: string;
}

/**
 * Direct-to-storage upload (contract: docs/architecture/api.md → "Uploads"): asks the server for a
 * signed upload token, sends the bytes straight to Supabase Storage and returns the `storagePath`
 * to pass to the API. The server re-checks the file before using it.
 */
export async function uploadDirect(db: SylloClient, file: File, purpose: UploadPurpose): Promise<string> {
  const ticket = await api.post<UploadTicket>("/api/v1/uploads", { purpose, fileName: file.name || "upload", mimeType: file.type, size: file.size });
  const { error } = await db.storage.from(ticket.bucket).uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: ticket.contentType });
  if (error) throw error;
  return ticket.storagePath;
}
