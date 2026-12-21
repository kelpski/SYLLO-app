/**
 * Always-available import paths (the functional alternative to automatic school sync):
 * manual input, screenshot/photo import, pasted text, PDF and calendar (.ics) files.
 * Provides upload validation shared by the web and mobile apps' server endpoints.
 */
import type { MessageRef } from "./types";

export type ImportSourceId = "manual" | "screenshot" | "text" | "pdf" | "ics";

export interface ImportSourceSpec {
  id: ImportSourceId;
  /** Accepted MIME types (empty for non-file sources). */
  mimeTypes: readonly string[];
  /** Max size in bytes for file sources; max characters for text. */
  maxSize: number;
  maxFiles: number;
  /** Uses the AI provider (falls back to basic lexicon extraction when AI is unavailable). */
  usesAi: boolean;
}

export const IMPORT_SOURCES: Record<ImportSourceId, ImportSourceSpec> = {
  manual: { id: "manual", mimeTypes: [], maxSize: 0, maxFiles: 0, usesAi: false },
  screenshot: {
    id: "screenshot",
    mimeTypes: ["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"],
    maxSize: 10 * 1024 * 1024,
    maxFiles: 10,
    usesAi: true,
  },
  text: { id: "text", mimeTypes: ["text/plain"], maxSize: 20_000, maxFiles: 1, usesAi: true },
  pdf: { id: "pdf", mimeTypes: ["application/pdf"], maxSize: 20 * 1024 * 1024, maxFiles: 3, usesAi: true },
  ics: { id: "ics", mimeTypes: ["text/calendar", "application/ics", "text/plain", "application/octet-stream"], maxSize: 5 * 1024 * 1024, maxFiles: 1, usesAi: false },
};

export interface ImportFileCandidate {
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export type ImportValidation = { ok: true } | { ok: false; error: MessageRef };

/** Magic-number sniffing for the first bytes of an upload (do not trust client MIME types). */
export function sniffMimeType(head: Uint8Array): string | null {
  const b = head;
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8] ?? 0, b[9] ?? 0, b[10] ?? 0, b[11] ?? 0);
    if (/^(heic|heix|hevc|hevx|mif1|msf1)$/.test(brand)) return "image/heic";
  }
  if (starts(0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(b.slice(0, 64)).replace(/^\uFEFF/, "");
  if (/^BEGIN:VCALENDAR/i.test(text.trim())) return "text/calendar";
  return null;
}

export function validateImportFiles(source: ImportSourceId, files: readonly ImportFileCandidate[], heads?: readonly Uint8Array[]): ImportValidation {
  const spec = IMPORT_SOURCES[source];
  if (spec.maxFiles === 0) return { ok: false, error: { key: "import.errors.noFilesExpected" } };
  if (files.length === 0) return { ok: false, error: { key: "import.errors.noFiles" } };
  if (files.length > spec.maxFiles) return { ok: false, error: { key: "import.errors.tooManyFiles", params: { max: spec.maxFiles } } };
  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    if (f.sizeBytes <= 0) return { ok: false, error: { key: "import.errors.emptyFile", params: { name: f.name } } };
    if (f.sizeBytes > spec.maxSize) {
      return { ok: false, error: { key: "import.errors.fileTooLarge", params: { name: f.name, maxMb: Math.round(spec.maxSize / 1024 / 1024) } } };
    }
    const sniffed = heads?.[i] ? sniffMimeType(heads[i]!) : null;
    const type = sniffed ?? f.mimeType;
    if (!spec.mimeTypes.includes(type)) return { ok: false, error: { key: "import.errors.unsupportedType", params: { name: f.name } } };
    if (source === "ics" && heads?.[i] && sniffed !== "text/calendar") {
      return { ok: false, error: { key: "import.errors.unsupportedType", params: { name: f.name } } };
    }
  }
  return { ok: true };
}

export function validateImportText(text: string): ImportValidation {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: { key: "import.errors.emptyText" } };
  if (trimmed.length > IMPORT_SOURCES.text.maxSize) {
    return { ok: false, error: { key: "import.errors.textTooLong", params: { max: IMPORT_SOURCES.text.maxSize } } };
  }
  return { ok: true };
}
