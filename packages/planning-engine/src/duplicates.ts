/**
 * Duplicate detection for imported / created tasks.
 *
 * Normalisation (comparison only — originals are never modified): NFC, lower-case, Latvian
 * diacritics stripped, punctuation removed, whitespace collapsed, ordinal numerals unified
 * ("5. un 6. uzdevums" → "5 6 uzd"), ranges expanded ("5.–7." → "5 6 7"), common
 * abbreviations unified (uzd./uzdevums/exercise/ex → "uzd", lpp./lappuse/page/p. → "lpp"),
 * filler words dropped (un, and, the, uz, līdz, …).
 *
 * Text similarity = ½·Jaccard(tokens) + ½·Dice(character trigrams). If both texts contain
 * numbers and the number sets differ ("5. uzd" vs "6. uzd"), similarity is halved.
 *
 * score = 0.7·text + 0.15·subject + 0.15·date, where subject = 1 same / 0.5 unknown / 0 differ
 * and date = 1 same / 0.5 ±1 day or both missing / 0 otherwise. Different known subjects cap
 * the score at 0.6. A matching source id (same source + external id) or identical content hash
 * is a definite duplicate. `isDuplicate` when score ≥ threshold (default 0.8).
 */
import { diffDaysLocal, foldForComparison } from "@syllo/utils";
import { sha256Hex } from "./sha256";
import { type Message, msg } from "./types";

export interface DuplicateCandidate {
  id?: string;
  title: string;
  instructions?: string | null;
  subjectId?: string | null;
  dueDate?: string | null;
  source?: string | null;
  sourceExternalId?: string | null;
  contentHash?: string | null;
}

export interface DuplicateResult {
  isDuplicate: boolean;
  score: number;
  matchedTaskId: string | null;
  reason: Message | null;
}

const ABBREVIATIONS: Record<string, string> = {
  uzd: "uzd",
  uzdevums: "uzd",
  uzdevumi: "uzd",
  uzdevumu: "uzd",
  uzdevumus: "uzd",
  exercise: "uzd",
  exercises: "uzd",
  ex: "uzd",
  task: "uzd",
  tasks: "uzd",
  lpp: "lpp",
  lappuse: "lpp",
  lappuses: "lpp",
  lappusi: "lpp",
  page: "lpp",
  pages: "lpp",
  p: "lpp",
  pp: "lpp",
  nr: "nr",
  numurs: "nr",
};
const STOPWORDS = new Set(["un", "and", "the", "a", "an", "uz", "lidz", "to", "of", "for", "ar", "no", "in", "ka", "par", "jaizpilda", "do"]);

/** Normalised token list (see module docs). */
export function normalizeTaskTokens(text: string): string[] {
  const folded = foldForComparison(text)
    // ranges like 5.-7. / 5–7
    .replace(/(\d+)\.?\s*[-–—]\s*(\d+)\.?/g, (_m, a: string, b: string) => {
      const x = Number(a);
      const y = Number(b);
      if (y > x && y - x <= 20) return Array.from({ length: y - x + 1 }, (_v, i) => String(x + i)).join(" ");
      return `${a} ${b}`;
    })
    .replace(/(\d+)[.,](?!\d)/g, "$1 ") // ordinal "5." → "5"
    .replace(/[^a-z0-9\s]/g, " ");
  const tokens: string[] = [];
  for (const raw of folded.split(/\s+/)) {
    if (!raw) continue;
    const t = ABBREVIATIONS[raw] ?? raw;
    if (STOPWORDS.has(t)) continue;
    tokens.push(t);
  }
  return tokens;
}

export function normalizeTaskText(text: string): string {
  return normalizeTaskTokens(text).join(" ");
}

function trigrams(s: string): Map<string, number> {
  const padded = `  ${s} `;
  const m = new Map<string, number>();
  for (let i = 0; i + 3 <= padded.length; i++) {
    const g = padded.slice(i, i + 3);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

export function jaccard(a: readonly string[], b: readonly string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function trigramSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  const A = trigrams(a);
  const B = trigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, n] of A) {
    inter += Math.min(n, B.get(g) ?? 0);
    total += n;
  }
  for (const n of B.values()) total += n;
  return total === 0 ? 0 : (2 * inter) / total;
}

/** Text similarity 0..1 between two task texts. */
export function textSimilarity(a: string, b: string): number {
  const ta = normalizeTaskTokens(a);
  const tb = normalizeTaskTokens(b);
  let sim = 0.5 * jaccard(ta, tb) + 0.5 * trigramSimilarity(ta.join(" "), tb.join(" "));
  const na = ta.filter((t) => /^\d+$/.test(t)).sort();
  const nb = tb.filter((t) => /^\d+$/.test(t)).sort();
  if (na.length && nb.length && na.join(",") !== nb.join(",")) sim *= 0.5;
  return Math.round(sim * 1000) / 1000;
}

const fullText = (c: DuplicateCandidate) => `${c.title} ${c.instructions ?? ""}`.trim();

/**
 * Stable hash of a task's identifying content for re-import idempotency:
 * SHA-256 of `subjectId | dueDate | normalised(title + instructions)`.
 */
export function contentHash(c: Pick<DuplicateCandidate, "title" | "instructions" | "subjectId" | "dueDate">): string {
  return sha256Hex([c.subjectId ?? "", c.dueDate ?? "", normalizeTaskText(fullText(c as DuplicateCandidate))].join("|"));
}

export interface DuplicateOptions {
  threshold?: number;
}

export function compareTasks(a: DuplicateCandidate, b: DuplicateCandidate): { score: number; reason: Message } {
  if (a.source && a.sourceExternalId && a.source === b.source && a.sourceExternalId === b.sourceExternalId) {
    return { score: 1, reason: msg("duplicate.reason.sameSource") };
  }
  const ha = a.contentHash ?? null;
  const hb = b.contentHash ?? null;
  if (ha && hb && ha === hb) return { score: 1, reason: msg("duplicate.reason.identicalContent") };
  const text = textSimilarity(fullText(a), fullText(b));
  const sa = a.subjectId ?? null;
  const sb = b.subjectId ?? null;
  const subject = sa && sb ? (sa === sb ? 1 : 0) : 0.5;
  const da = a.dueDate ?? null;
  const db = b.dueDate ?? null;
  const date = da && db ? (da === db ? 1 : Math.abs(diffDaysLocal(da, db)) <= 1 ? 0.5 : 0) : da || db ? 0.25 : 0.5;
  let score = 0.7 * text + 0.15 * subject + 0.15 * date;
  if (subject === 0) score = Math.min(score, 0.6);
  score = Math.round(score * 1000) / 1000;
  const reason =
    subject === 1 && date === 1 && text >= 0.6
      ? msg("duplicate.reason.sameSubjectAndDate", { percent: Math.round(text * 100) })
      : msg("duplicate.reason.similarText", { percent: Math.round(text * 100) });
  return { score, reason };
}

/** Best duplicate match for `candidate` among `existing` (ties → lowest id). */
export function findDuplicate(
  candidate: DuplicateCandidate,
  existing: readonly DuplicateCandidate[],
  options: DuplicateOptions = {},
): DuplicateResult {
  const threshold = options.threshold ?? 0.8;
  let best: { score: number; id: string | null; reason: Message } | null = null;
  for (const e of existing) {
    if (candidate.id && e.id === candidate.id) continue;
    const r = compareTasks(candidate, e);
    const id = e.id ?? null;
    if (!best || r.score > best.score || (r.score === best.score && (id ?? "") < (best.id ?? ""))) {
      best = { score: r.score, id, reason: r.reason };
    }
  }
  if (!best) return { isDuplicate: false, score: 0, matchedTaskId: null, reason: null };
  const isDuplicate = best.score >= threshold;
  return {
    isDuplicate,
    score: best.score,
    matchedTaskId: isDuplicate ? best.id : null,
    reason: isDuplicate ? best.reason : null,
  };
}
