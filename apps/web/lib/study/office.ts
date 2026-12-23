import { inflateRawSync } from "node:zlib";
import type { PageText } from "./chunking";

/**
 * Server-side only (node:zlib); kept free of "server-only" so it can be unit-tested.
 * Minimal reader for Office Open XML files (.docx, .pptx): reads the ZIP central directory,
 * inflates the XML parts and keeps their text runs. No macros or embedded objects are touched.
 * .pptx → one page per slide (slide numbers become page numbers); .docx → explicit page breaks.
 */

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

const MAX_ENTRY_BYTES = 30 * 1024 * 1024;

function readEntries(buf: Buffer): ZipEntry[] {
  // End of central directory record: scan back from the end (comment ≤ 64 KiB).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a ZIP file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    entries.push({ name, method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readEntry(buf: Buffer, e: ZipEntry): string {
  const p = e.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error("Bad local header");
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return data.toString("utf8");
  if (e.method === 8) return inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES }).toString("utf8");
  throw new Error(`Unsupported ZIP method ${e.method}`);
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/** Paragraph-aware text from WordprocessingML / DrawingML runs. */
function xmlText(xml: string, para: RegExp, run: RegExp): string {
  const paragraphs: string[] = [];
  for (const p of xml.split(para)) {
    const runs = [...p.matchAll(run)].map((m) => decodeXml(m[1] ?? ""));
    const text = runs.join("").trim();
    if (text) paragraphs.push(text);
  }
  return paragraphs.join("\n\n");
}

export function extractOfficePages(bytes: Uint8Array, kind: "docx" | "pptx"): PageText[] {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = readEntries(buf);
  if (kind === "pptx") {
    const slides = entries
      .map((e) => ({ e, n: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(e.name)?.[1] ?? Number.NaN) }))
      .filter((x) => Number.isFinite(x.n))
      .sort((a, b) => a.n - b.n);
    return slides.map(({ e, n }) => ({ pageNumber: n, text: xmlText(readEntry(buf, e), /<\/a:p>/, /<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g) }));
  }
  const doc = entries.find((e) => e.name === "word/document.xml");
  if (!doc) return [];
  const xml = readEntry(buf, doc);
  const pages = xml.split(/<w:br [^>]*w:type="page"[^>]*\/>|<w:lastRenderedPageBreak\/>/);
  const texts = pages.map((p) => xmlText(p, /<\/w:p>/, /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g));
  return texts.length > 1 ? texts.map((text, i) => ({ pageNumber: i + 1, text })) : [{ pageNumber: null, text: texts[0] ?? "" }];
}
