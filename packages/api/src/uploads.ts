/**
 * Direct-to-storage uploads. Serverless hosts cap request bodies (Vercel ≈4.5 MB), so files go
 * straight from the client to a private Supabase Storage bucket:
 *
 *   1. POST /api/v1/uploads {purpose, fileName, mimeType, size} → planUpload() picks the bucket and
 *      a server-chosen path `<uid>/<purpose>/<uuid>.<ext>` and returns a signed upload token;
 *   2. the client uploads the bytes with that token (Storage enforces the bucket's size/MIME limits);
 *   3. the client passes `storagePath` (`<bucket>/<uid>/<purpose>/<uuid>.<ext>`) to imports / chat;
 *      the server re-checks the prefix, downloads the object, re-checks the size and magic bytes
 *      (readStagedUpload) and only then processes it.
 *
 * Inline bodies (multipart / base64) stay supported for small files up to INLINE_UPLOAD_MAX_BYTES.
 */
import { IMPORT_SOURCES, sniffMimeType } from "@syllo/integrations";
import { ApiError } from "./errors";

export const UPLOAD_PURPOSES = ["import", "chat_image", "document", "attachment"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/** Largest request body accepted for multipart / inline uploads; bigger files must use /uploads. */
export const INLINE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

/** Supabase signed upload URLs are valid for 2 hours (fixed by Supabase). */
export const SIGNED_UPLOAD_TTL_SECONDS = 2 * 60 * 60;

/** Unclaimed staged uploads (`import`, `chat_image`) are deleted by the daily purge after this. */
export const STAGED_UPLOAD_RETENTION_HOURS = 24;

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/markdown": "md",
  [DOCX]: "docx",
  [PPTX]: "pptx",
  [XLSX]: "xlsx",
};
const EXTENSION_MIME: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(MIME_EXTENSIONS).map(([m, e]) => [e, m]));

export interface UploadRule {
  bucket: "imports" | "attachments" | "documents";
  maxBytes: number;
  mimeTypes: readonly string[];
}

/** Limits per purpose; they match (or are stricter than) the bucket limits in migrations 0010/0016. */
export const UPLOAD_RULES: Readonly<Record<UploadPurpose, UploadRule>> = {
  import: {
    bucket: "imports",
    maxBytes: Math.max(IMPORT_SOURCES.screenshot.maxSize, IMPORT_SOURCES.pdf.maxSize),
    mimeTypes: [...IMPORT_SOURCES.screenshot.mimeTypes, ...IMPORT_SOURCES.pdf.mimeTypes],
  },
  chat_image: { bucket: "attachments", maxBytes: 10 * 1024 * 1024, mimeTypes: ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"] },
  document: { bucket: "documents", maxBytes: 50 * 1024 * 1024, mimeTypes: ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain", "text/markdown", DOCX, PPTX] },
  attachment: {
    bucket: "attachments",
    maxBytes: 25 * 1024 * 1024,
    mimeTypes: ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif", "image/gif", "application/pdf", "text/plain", "text/markdown", DOCX, PPTX, XLSX],
  },
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STAGED_PATH = new RegExp(`^(imports|attachments|documents)/(${UUID})/(import|chat_image|document|attachment)/(${UUID})\\.([a-z]{2,4})$`);

export interface PlannedUpload {
  bucket: UploadRule["bucket"];
  /** Object path inside the bucket. */
  path: string;
  /** `<bucket>/<path>`: what the client sends back to imports / chat. */
  storagePath: string;
  contentType: string;
  maxBytes: number;
}

function invalid(message: string, reason: string, extra: Record<string, unknown> = {}): ApiError {
  return new ApiError("validation_failed", message, { details: { reason, ...extra } });
}

/** Validates an upload request and chooses where the file goes. The client never picks the path. */
export function planUpload(
  userId: string,
  input: { purpose: UploadPurpose; mimeType: string; size: number },
  newId: () => string = () => crypto.randomUUID(),
): PlannedUpload {
  const rule = UPLOAD_RULES[input.purpose];
  const mime = input.mimeType.toLowerCase();
  if (!rule.mimeTypes.includes(mime)) throw invalid("This file type is not supported here.", "unsupported_type", { messageKey: "import.errors.unsupportedType", allowed: rule.mimeTypes });
  if (!Number.isInteger(input.size) || input.size <= 0) throw invalid("The file is empty.", "empty_file", { messageKey: "import.errors.emptyFile" });
  if (input.size > rule.maxBytes) throw invalid("The file is too large.", "file_too_large", { messageKey: "import.errors.fileTooLarge", maxBytes: rule.maxBytes, params: { maxMb: Math.round(rule.maxBytes / 1024 / 1024) } });
  const path = `${userId}/${input.purpose}/${newId()}.${MIME_EXTENSIONS[mime]}`;
  return { bucket: rule.bucket, path, storagePath: `${rule.bucket}/${path}`, contentType: mime, maxBytes: rule.maxBytes };
}

/**
 * Parses a `storagePath` returned by planUpload and checks it belongs to the caller and to the
 * expected purpose. Anything else (other users' prefixes, `..`, client-made paths) is refused.
 */
export function parseStagedPath(userId: string, storagePath: string, purposes: readonly UploadPurpose[]): { bucket: UploadRule["bucket"]; path: string; purpose: UploadPurpose; mimeType: string } {
  const m = STAGED_PATH.exec(storagePath);
  if (!m) throw new ApiError("forbidden", "This upload is not accessible.", { details: { reason: "invalid_storage_path" } });
  const [, bucket, owner, purpose, , ext] = m as unknown as [string, UploadRule["bucket"], string, UploadPurpose, string, string];
  if (owner !== userId.toLowerCase()) throw new ApiError("forbidden", "This upload is not accessible.", { details: { reason: "not_owner" } });
  if (!purposes.includes(purpose) || UPLOAD_RULES[purpose].bucket !== bucket) throw new ApiError("forbidden", "This upload is not accessible.", { details: { reason: "wrong_purpose" } });
  const mimeType = EXTENSION_MIME[ext];
  if (!mimeType || !UPLOAD_RULES[purpose].mimeTypes.includes(mimeType)) throw new ApiError("forbidden", "This upload is not accessible.", { details: { reason: "invalid_storage_path" } });
  return { bucket, path: storagePath.slice(bucket.length + 1), purpose, mimeType };
}

const ZIP = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
const GIF = (b: Uint8Array) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;

/** Do the file's first bytes prove the declared type? Text must not contain NUL bytes. */
export function contentMatchesType(mimeType: string, bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  if (mimeType === "text/plain" || mimeType === "text/markdown") return !head.includes(0);
  if (mimeType === "image/gif") return GIF(head);
  if (mimeType === DOCX || mimeType === PPTX || mimeType === XLSX) return ZIP(head);
  const sniffed = sniffMimeType(head.subarray(0, 64));
  if (!sniffed) return false;
  if (sniffed.startsWith("image/hei") && mimeType.startsWith("image/hei")) return true;
  return sniffed === mimeType;
}

/** Minimal storage surface (service-role client). */
export interface StagedStorage {
  storage: {
    from(bucket: string): {
      download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
    };
  };
}

export interface StagedFile {
  bucket: UploadRule["bucket"];
  path: string;
  storagePath: string;
  purpose: UploadPurpose;
  mimeType: string;
  name: string;
  bytes: Uint8Array;
}

/** Downloads a staged upload and enforces ownership, size and magic bytes again (never trust the upload step). */
export async function readStagedUpload(admin: StagedStorage, userId: string, storagePath: string, purposes: readonly UploadPurpose[], maxBytes?: number): Promise<StagedFile> {
  const ref = parseStagedPath(userId, storagePath, purposes);
  const limit = Math.min(maxBytes ?? Number.POSITIVE_INFINITY, UPLOAD_RULES[ref.purpose].maxBytes);
  const { data, error } = await admin.storage.from(ref.bucket).download(ref.path);
  if (error || !data) throw new ApiError("not_found", "The uploaded file was not found. Upload it again.", { details: { reason: "upload_missing" } });
  if (data.size <= 0) throw invalid("The file is empty.", "empty_file", { messageKey: "import.errors.emptyFile" });
  if (data.size > limit) throw invalid("The file is too large.", "file_too_large", { messageKey: "import.errors.fileTooLarge", maxBytes: limit });
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (!contentMatchesType(ref.mimeType, bytes)) throw invalid("The file content does not match its type.", "type_mismatch", { messageKey: "import.errors.unsupportedType" });
  return { ...ref, storagePath, name: ref.path.split("/").pop()!, bytes };
}
