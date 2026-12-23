/**
 * Splits extracted document text into search/AI chunks that never span pages, so every chunk
 * keeps an exact page number for citations. Pure and deterministic.
 */

export interface PageText {
  /** 1-based page number, or null for formats without pages (plain text). */
  pageNumber: number | null;
  text: string;
}

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
  /** Rough token estimate (≈ 4 characters per token). */
  tokenCount: number;
}

export interface ChunkOptions {
  /** Target maximum characters per chunk (default 1 200). */
  maxChars?: number;
  /** Characters of the previous chunk (same page) repeated at the start of the next (default 120). */
  overlap?: number;
  /** Pages whose normalised text is shorter than this are skipped (default 1). */
  minChars?: number;
}

export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

/** Normalises whitespace while keeping paragraph breaks (blank lines). */
export function normaliseText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00ad/g, "") // soft hyphens
    .replace(/[\t\f\v\u00a0]+/g, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain text → pages: form feeds (\f) mark page breaks; otherwise one page without a number. */
export function splitPlainTextPages(text: string): PageText[] {
  if (text.includes("\f")) {
    return text.split("\f").map((t, i) => ({ pageNumber: i + 1, text: t }));
  }
  return [{ pageNumber: null, text }];
}

function splitSentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?…]+(?:[.!?…]+["'»”)]*\s*|$)/g);
  return (parts ?? [paragraph]).map((s) => s.trim()).filter(Boolean);
}

function hardSplit(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Units no longer than `max`: paragraphs, else sentences, else hard word splits. */
function units(text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.replace(/\n/g, " ").trim();
    if (!p) continue;
    if (p.length <= max) {
      out.push(p);
      continue;
    }
    for (const s of splitSentences(p)) {
      if (s.length <= max) out.push(s);
      else out.push(...hardSplit(s, max));
    }
  }
  return out;
}

function overlapTail(text: string, overlap: number): string {
  if (overlap <= 0 || text.length <= overlap) return "";
  const tail = text.slice(-overlap);
  const space = tail.indexOf(" ");
  return space >= 0 ? tail.slice(space + 1) : tail;
}

export function chunkPages(pages: readonly PageText[], options: ChunkOptions = {}): TextChunk[] {
  const maxChars = Math.max(200, options.maxChars ?? 1200);
  const overlap = Math.min(Math.floor(maxChars / 3), Math.max(0, options.overlap ?? 120));
  const minChars = Math.max(1, options.minChars ?? 1);
  const chunks: TextChunk[] = [];
  const push = (pageNumber: number | null, content: string) => {
    const c = content.trim();
    if (!c) return;
    chunks.push({ chunkIndex: chunks.length, pageNumber, content: c, tokenCount: estimateTokens(c) });
  };

  for (const page of pages) {
    const text = normaliseText(page.text);
    if (text.length < minChars) continue;
    let current = "";
    let fresh = true; // `current` holds only overlap from the previous chunk
    for (const unit of units(text, maxChars - overlap)) {
      const candidate = current ? `${current} ${unit}` : unit;
      if (candidate.length <= maxChars) {
        current = candidate;
        fresh = false;
        continue;
      }
      if (!fresh) push(page.pageNumber, current);
      const tail = overlapTail(current, overlap);
      current = tail ? `${tail} ${unit}` : unit;
      fresh = false;
    }
    if (!fresh) push(page.pageNumber, current);
  }
  return chunks;
}

/** Text of a document's chunks for one page (overlap removed is not attempted: for display). */
export function pageNumbersOf(chunks: readonly Pick<TextChunk, "pageNumber">[]): number[] {
  return [...new Set(chunks.map((c) => c.pageNumber).filter((p): p is number => p !== null))].sort((a, b) => a - b);
}

/** Builds the material block sent to AI, with page markers the model can cite. */
export function materialWithPageMarkers(
  chunks: readonly Pick<TextChunk, "pageNumber" | "content">[],
  maxChars = 30_000,
): { text: string; truncated: boolean } {
  let out = "";
  let lastPage: number | null | undefined;
  for (const c of chunks) {
    const marker = c.pageNumber !== lastPage ? `\n[page ${c.pageNumber ?? "-"}]\n` : " ";
    const piece = `${marker}${c.content}`;
    if (out.length + piece.length > maxChars) return { text: out.trim(), truncated: true };
    out += piece;
    lastPage = c.pageNumber;
  }
  return { text: out.trim(), truncated: false };
}
