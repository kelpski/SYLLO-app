/**
 * Small, dependency-free text helpers that behave identically on Node, browsers and Hermes.
 * We deliberately avoid regex lookbehind and Unicode property escapes for Hermes safety.
 */

const LATVIAN_FOLD: Record<string, string> = {
  ā: "a",
  č: "c",
  ē: "e",
  ģ: "g",
  ī: "i",
  ķ: "k",
  ļ: "l",
  ņ: "n",
  š: "s",
  ū: "u",
  ž: "z",
  ō: "o",
  ŗ: "r",
  Ā: "A",
  Č: "C",
  Ē: "E",
  Ģ: "G",
  Ī: "I",
  Ķ: "K",
  Ļ: "L",
  Ņ: "N",
  Š: "S",
  Ū: "U",
  Ž: "Z",
  Ō: "O",
  Ŗ: "R",
};

/**
 * Removes diacritics (Latvian letters explicitly, others via NFD) **for comparison only**.
 * The result has the same number of UTF-16 code units as the NFC-normalised input for all
 * Latvian/Latin-1 letters, so indices can be mapped back to the original string.
 */
export function stripDiacritics(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    const folded = LATVIAN_FOLD[ch];
    if (folded !== undefined) {
      out += folded;
      continue;
    }
    if (ch.charCodeAt(0) < 128) {
      out += ch;
      continue;
    }
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    out += base.length === ch.length ? base : ch;
  }
  return out;
}

/** Letters used in Latvian and English (plus common Latin-1) — a Hermes-safe "\p{L}". */
export function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) return true;
  if (c >= 0xc0 && c <= 0x24f && c !== 0xd7 && c !== 0xf7) return true; // Latin-1 + Latin Extended-A/B
  return false;
}

export interface Token {
  /** Lower-cased, diacritic-stripped token text. */
  norm: string;
  /** Original token text. */
  raw: string;
  start: number;
  end: number;
  kind: "word" | "number" | "punct";
}

/**
 * Splits text into word / number / punctuation tokens with offsets into the NFC-normalised
 * input. Numbers are runs of digits. Whitespace is dropped.
 */
export function tokenize(input: string): Token[] {
  const text = input.normalize("NFC");
  const folded = lowerPreservingLength(stripDiacritics(text));
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const start = i;
    if (ch >= "0" && ch <= "9") {
      while (i < text.length && text[i]! >= "0" && text[i]! <= "9") i++;
      tokens.push({ norm: folded.slice(start, i), raw: text.slice(start, i), start, end: i, kind: "number" });
      continue;
    }
    if (isWordChar(ch)) {
      while (i < text.length && isWordChar(text[i]) && !(text[i]! >= "0" && text[i]! <= "9")) i++;
      tokens.push({ norm: folded.slice(start, i), raw: text.slice(start, i), start, end: i, kind: "word" });
      continue;
    }
    i++;
    tokens.push({ norm: ch, raw: ch, start, end: i, kind: "punct" });
  }
  return tokens;
}

/** `toLowerCase` per character, keeping characters whose lower-case form changes length. */
export function lowerPreservingLength(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

/** Lower-case, strip diacritics, collapse whitespace, trim. */
export function foldForComparison(text: string): string {
  return stripDiacritics(text).toLowerCase().replace(/\s+/g, " ").trim();
}
