/**
 * Upload rules for the private `documents` bucket. They mirror the bucket's server-side limits
 * (migration 0010: 50 MiB, allowed MIME types) so students get a clear message before uploading;
 * Storage enforces the same rules again on the server.
 */
import type { Enums } from "@syllo/database";

export type DocumentKind = Enums<"document_kind">;

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

export const MATERIAL_TYPES = ["notes", "handwritten", "worksheet", "textbook", "presentation", "summary", "past_paper", "other"] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];

/** Tags starting with this prefix are system tags (material type), hidden from the tag list. */
export const TYPE_TAG_PREFIX = "type:";

export interface AllowedFileType {
  mime: string;
  extensions: readonly string[];
  kind: DocumentKind;
  /** Whether Werloo can extract text on the server without AI. */
  extractable: "pdf" | "text" | "office" | "vision";
}

export const ALLOWED_FILE_TYPES: readonly AllowedFileType[] = [
  { mime: "application/pdf", extensions: ["pdf"], kind: "pdf", extractable: "pdf" },
  { mime: "image/png", extensions: ["png"], kind: "image", extractable: "vision" },
  { mime: "image/jpeg", extensions: ["jpg", "jpeg"], kind: "image", extractable: "vision" },
  { mime: "image/webp", extensions: ["webp"], kind: "image", extractable: "vision" },
  { mime: "text/plain", extensions: ["txt"], kind: "text", extractable: "text" },
  { mime: "text/markdown", extensions: ["md", "markdown"], kind: "text", extractable: "text" },
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: ["docx"],
    kind: "other",
    extractable: "office",
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extensions: ["pptx"],
    kind: "other",
    extractable: "office",
  },
];

export const ACCEPT_ATTRIBUTE = ALLOWED_FILE_TYPES.flatMap((t) => [t.mime, ...t.extensions.map((e) => `.${e}`)]).join(",");

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1]!.toLowerCase() : "";
}

/** Resolves the file type from the MIME type, falling back to the extension (browsers often send "" for .md). */
export function resolveFileType(file: { name: string; type: string }): AllowedFileType | null {
  const byMime = ALLOWED_FILE_TYPES.find((t) => t.mime === file.type);
  if (byMime) return byMime;
  if (file.type && file.type !== "application/octet-stream" && !file.type.startsWith("text/")) return null;
  const ext = extensionOf(file.name);
  return ALLOWED_FILE_TYPES.find((t) => t.extensions.includes(ext)) ?? null;
}

export type FileValidationError = "type" | "size" | "empty";

export function validateUpload(file: { name: string; type: string; size: number }): { ok: true; type: AllowedFileType } | { ok: false; error: FileValidationError } {
  const type = resolveFileType(file);
  if (!type) return { ok: false, error: "type" };
  if (file.size <= 0) return { ok: false, error: "empty" };
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, error: "size" };
  return { ok: true, type };
}

/** Safe object name: ASCII-only, no path separators, keeps the extension. */
export function sanitiseFileName(name: string): string {
  const ext = extensionOf(name);
  const base = name
    .replace(/\.[^.]+$/, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}

/** Storage key under the owner's prefix (required by Storage RLS and the documents CHECK). */
export function documentStoragePath(userId: string, id: string, fileName: string): string {
  return `${userId}/${id}/${sanitiseFileName(fileName)}`;
}

export function titleFromFileName(name: string): string {
  const t = name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
  return (t || name).slice(0, 300);
}

/** Magic-byte sniffing used by the server before extraction (never trust the client MIME type). */
export function sniffMatches(type: AllowedFileType, head: Uint8Array): boolean {
  const starts = (...bytes: number[]) => bytes.every((b, i) => head[i] === b);
  switch (type.mime) {
    case "application/pdf":
      return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return starts(0x50, 0x4b, 0x03, 0x04); // zip
    default: {
      // Text: reject NUL bytes in the first KiB (binary files).
      for (let i = 0; i < Math.min(head.length, 1024); i++) if (head[i] === 0) return false;
      return true;
    }
  }
}

export function materialTypeOf(tags: readonly string[]): MaterialType | null {
  const tag = tags.find((t) => t.startsWith(TYPE_TAG_PREFIX));
  const value = tag?.slice(TYPE_TAG_PREFIX.length);
  return (MATERIAL_TYPES as readonly string[]).includes(value ?? "") ? (value as MaterialType) : null;
}

export function userTags(tags: readonly string[]): string[] {
  return tags.filter((t) => !t.startsWith(TYPE_TAG_PREFIX));
}

export function withMaterialType(tags: readonly string[], type: MaterialType | null): string[] {
  const rest = userTags(tags);
  return type ? [`${TYPE_TAG_PREFIX}${type}`, ...rest] : rest;
}

/** Comma/Enter separated tag input → normalised unique tags. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[,;\n]/)) {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!t || t.startsWith(TYPE_TAG_PREFIX)) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.slice(0, 20);
}

export function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KB", "MB", "GB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: i === 0 ? 0 : 1 }).format(v)} ${units[i]}`;
}
