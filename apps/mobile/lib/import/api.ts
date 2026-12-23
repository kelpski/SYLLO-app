/**
 * Smart Import client (`/api/v1/imports`): upload screenshots / photos / PDFs (multipart
 * `files[]`) or pasted text, then review the extracted candidates before anything is created.
 */
import type { ImportBatchRow, ImportCandidateRow } from "@syllo/database";

import { api, ApiError, isOnline } from "../api";
import { errorFromResponse } from "../apiErrors";
import { invalidate } from "../data/queryBus";
import { env } from "../env";
import { getAccessToken } from "../supabase";

export type ImportKind = "screenshot" | "photo" | "pdf" | "text" | "timetable" | "share";

export interface ImportFile {
  uri: string;
  name: string;
  mimeType: string;
}

export interface ImportResult {
  batch: ImportBatchRow;
  candidates: ImportCandidateRow[];
}

export async function uploadImport(kind: ImportKind, files: ImportFile[], retainUpload: boolean): Promise<ImportResult> {
  if (!env.apiUrl) throw new ApiError("requires_configuration", "EXPO_PUBLIC_API_URL is not set.");
  const token = await getAccessToken();
  if (!token) throw new ApiError("unauthorized", "Signed out.", 401);
  const form = new FormData();
  form.append("kind", kind);
  form.append("retainUpload", String(retainUpload));
  // React Native FormData accepts { uri, name, type } file descriptors.
  for (const f of files) form.append("files[]", { uri: f.uri, name: f.name, type: f.mimeType } as unknown as Blob);
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/api/v1/imports`, { method: "POST", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, body: form });
  } catch {
    throw new ApiError((await isOnline()) ? "unavailable" : "offline", "The Syllo server could not be reached.");
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) throw errorFromResponse(res.status, body, res.headers);
  return (body as { data: ImportResult }).data;
}

export function importText(text: string, kind: "text" | "timetable" = "text") {
  return api.post<ImportResult>("/imports", { kind, text });
}

export function getImport(id: string) {
  return api.get<ImportResult>(`/imports/${encodeURIComponent(id)}`);
}

export interface CandidateDecision {
  id: string;
  selected: boolean;
  edits?: Partial<Pick<ImportCandidateRow, "title" | "due_date" | "due_time" | "subject_id" | "task_type" | "estimated_minutes">>;
  mergeIntoTaskId?: string;
}

export async function confirmImport(id: string, candidates: CandidateDecision[]) {
  const r = await api.post<unknown>(`/imports/${encodeURIComponent(id)}/confirm`, { candidates });
  invalidate("tasks", "lessons", "subjects");
  return r;
}

export function cancelImport(id: string) {
  return api.delete<unknown>(`/imports/${encodeURIComponent(id)}`);
}
