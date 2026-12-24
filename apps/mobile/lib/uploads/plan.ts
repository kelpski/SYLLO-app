/**
 * Direct-to-storage upload contract (`POST /api/v1/uploads`, docs/architecture/api.md "Uploads").
 * Pure helpers (unit-tested); the I/O lives in `direct.ts`.
 */
export type UploadPurpose = "import" | "chat_image" | "document" | "attachment";

export interface UploadTicket {
  bucket: string;
  path: string;
  storagePath: string;
  token: string;
  signedUrl: string;
  contentType: string;
  maxBytes: number;
  expiresAt: string;
}

/** Request bodies above this go direct (server limit is 4 MB + 64 KiB; keep headroom). */
export const DIRECT_UPLOAD_THRESHOLD = 3.5 * 1024 * 1024;

export function shouldUseDirectUpload(totalBytes: number): boolean {
  return totalBytes > DIRECT_UPLOAD_THRESHOLD;
}

/** Decoded size of a base64 string (ignores a `data:` prefix and padding). */
export function base64ByteLength(b64: string): number {
  const s = b64.replace(/^data:[^,]*,/, "").replace(/\s/g, "");
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((s.length * 3) / 4) - pad);
}

/** `422` with `details.reason: "use_direct_upload"` — retry the same files through `/uploads`. */
export function isUseDirectUpload(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { status, details } = e as { status?: unknown; details?: unknown };
  return status === 422 && !!details && typeof details === "object" && (details as { reason?: unknown }).reason === "use_direct_upload";
}

export function parseTicket(body: unknown): UploadTicket {
  const d = (body && typeof body === "object" && "data" in body ? (body as { data: unknown }).data : body) as Partial<UploadTicket> | null;
  const str = (v: unknown) => typeof v === "string" && v.length > 0;
  if (!d || !str(d.bucket) || !str(d.path) || !str(d.storagePath) || !str(d.token) || !str(d.contentType)) throw new Error("Invalid upload ticket.");
  return { bucket: d.bucket!, path: d.path!, storagePath: d.storagePath!, token: d.token!, signedUrl: d.signedUrl ?? "", contentType: d.contentType!, maxBytes: typeof d.maxBytes === "number" ? d.maxBytes : 0, expiresAt: d.expiresAt ?? "" };
}

/** `/imports` JSON `kind` for staged files (the server has no "share" kind). */
export function importKindForStaged(kind: string, mimeTypes: readonly string[]): "screenshot" | "photo" | "pdf" | "timetable" {
  if (kind === "screenshot" || kind === "photo" || kind === "pdf" || kind === "timetable") return kind;
  return mimeTypes.every((m) => m === "application/pdf") ? "pdf" : "screenshot";
}
