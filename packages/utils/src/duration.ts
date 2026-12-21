/**
 * Parses free-text durations in Latvian and English into minutes.
 *
 * Supported: "45 min", "45min", "45 minūtes", "90 minutes", "1h 30min", "1 h 30", "1,5 h",
 * "1.5h", "2 stundas", "1 st.", "pusstunda", "pusotra stunda", "half an hour", "an hour",
 * "an hour and a half", "1 hour and 15 minutes", "ceturtdaļstunda", "quarter of an hour",
 * "1:30 h". Components that follow each other are summed ("1h 30min" → 90).
 * Formatting durations for display is the i18n package's job.
 */
import { type Token, tokenize } from "./text";

export interface ParsedDuration {
  minutes: number;
  /** Substring of the NFC-normalised input that was interpreted. */
  matchedText: string;
  index: number;
}

// Token text is already lower-cased and diacritic-stripped ("minūtes" → "minutes").
const HOUR_UNITS = new Set([
  "h",
  "hr",
  "hrs",
  "hour",
  "hours",
  "st",
  "stunda",
  "stundas",
  "stundu",
  "stundam",
  "stundai",
  "stundina",
]);
const MINUTE_UNITS = new Set(["m", "min", "mins", "minute", "minutes", "minutem", "minuti", "minutu", "minutei"]);

const WORD_DURATIONS: Record<string, number> = {
  pusstunda: 30,
  pusstundu: 30,
  pusstundas: 30,
  pusstundai: 30,
  pusotra: 90, // "pusotra stunda" (unit consumed separately)
  pusotru: 90,
  ceturtdalstunda: 15,
  ceturtdalstundu: 15,
};

const EN_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  viena: 1,
  vienu: 1,
  divas: 2,
  divu: 2,
  tris: 3,
  cetras: 4,
};

const isUnitHour = (t: Token | undefined): boolean => !!t && t.kind === "word" && HOUR_UNITS.has(t.norm);
const isUnitMinute = (t: Token | undefined): boolean => !!t && t.kind === "word" && MINUTE_UNITS.has(t.norm);

interface Component {
  minutes: number;
  start: number; // token index
  end: number; // exclusive
}

/** Reads a number at token i: "1", "1,5", "1.5", or a number word. */
function readNumber(toks: Token[], i: number): { value: number; end: number } | null {
  const t = toks[i];
  if (!t) return null;
  if (t.kind === "number") {
    const sep = toks[i + 1];
    const frac = toks[i + 2];
    if (
      sep &&
      (sep.norm === "," || sep.norm === ".") &&
      sep.start === t.end &&
      frac?.kind === "number" &&
      frac.start === sep.end
    ) {
      return { value: Number(`${t.norm}.${frac.norm}`), end: i + 3 };
    }
    return { value: Number(t.norm), end: i + 1 };
  }
  if (t.kind === "word" && EN_NUMBERS[t.norm] !== undefined) return { value: EN_NUMBERS[t.norm]!, end: i + 1 };
  return null;
}

function readComponent(toks: Token[], i: number): Component | null {
  const t = toks[i];
  if (!t) return null;
  // word-only durations
  if (t.kind === "word") {
    if (WORD_DURATIONS[t.norm] !== undefined) {
      let end = i + 1;
      if ((t.norm === "pusotra" || t.norm === "pusotru") && isUnitHour(toks[end])) end++;
      else if (t.norm === "pusotra" || t.norm === "pusotru") return null;
      return { minutes: WORD_DURATIONS[t.norm]!, start: i, end };
    }
    // "half an hour", "half hour"
    if (t.norm === "half") {
      let j = i + 1;
      if (toks[j]?.norm === "an" || toks[j]?.norm === "a") j++;
      if (isUnitHour(toks[j])) return { minutes: 30, start: i, end: j + 1 };
      return null;
    }
    // "(a) quarter of an hour", "quarter hour"
    if (t.norm === "quarter" || (t.norm === "a" && toks[i + 1]?.norm === "quarter")) {
      let j = t.norm === "a" ? i + 2 : i + 1;
      if (toks[j]?.norm === "of") j++;
      if (toks[j]?.norm === "an" || toks[j]?.norm === "a") j++;
      if (isUnitHour(toks[j])) return { minutes: 15, start: i, end: j + 1 };
      return null;
    }
  }
  // h:mm (e.g. "1:30 h" or "1:30")
  if (t.kind === "number" && toks[i + 1]?.norm === ":" && toks[i + 2]?.kind === "number" && toks[i + 2]!.raw.length === 2) {
    const h = Number(t.norm);
    const m = Number(toks[i + 2]!.norm);
    if (m < 60) {
      // a bare "1:30" is too ambiguous (could be a clock time) — require an hour unit
      if (!isUnitHour(toks[i + 3])) return null;
      return { minutes: h * 60 + m, start: i, end: i + 4 };
    }
  }
  const num = readNumber(toks, i);
  if (!num) return null;
  let j = num.end;
  if (isUnitHour(toks[j])) {
    j++;
    if (toks[j]?.norm === ".") j++;
    let minutes = num.value * 60;
    // "an hour and a half"
    if (toks[j]?.norm === "and" && (toks[j + 1]?.norm === "a" || toks[j + 1]?.norm === "an") && toks[j + 2]?.norm === "half") {
      minutes += 30;
      j += 3;
    }
    return { minutes, start: i, end: j };
  }
  if (isUnitMinute(toks[j])) {
    j++;
    if (toks[j]?.norm === ".") j++;
    return { minutes: num.value, start: i, end: j };
  }
  return null;
}

/**
 * Finds the first duration expression in `text` and returns its total minutes (rounded to the
 * nearest whole minute), or `null` when none is found. "1h 30min", "1 h un 30 min",
 * "1 hour and 15 minutes" and "1h 30" (bare trailing minutes after hours) are summed.
 */
export function parseDurationText(text: string): ParsedDuration | null {
  const nfc = text.normalize("NFC");
  const toks = tokenize(nfc);
  for (let i = 0; i < toks.length; i++) {
    const first = readComponent(toks, i);
    if (!first) continue;
    let total = first.minutes;
    let end = first.end;
    let hadHours = isUnitHour(toks[first.end - 1]) || isUnitHour(toks[first.end - 2]);
    // chain further components: optional "and"/"un"/"," between
    for (;;) {
      let j = end;
      if (toks[j]?.norm === "and" || toks[j]?.norm === "un" || toks[j]?.norm === ",") j++;
      const next = readComponent(toks, j);
      if (next) {
        total += next.minutes;
        end = next.end;
        hadHours = false;
        continue;
      }
      // "1h 30" → bare minutes after an hour component
      const bare = toks[j];
      if (hadHours && j === end && bare?.kind === "number" && Number(bare.norm) < 60 && !toks[j + 1]?.norm.match(/^[.:,]$/)) {
        total += Number(bare.norm);
        end = j + 1;
      }
      break;
    }
    const startTok = toks[first.start]!;
    const endTok = toks[end - 1]!;
    return { minutes: Math.round(total), matchedText: nfc.slice(startTok.start, endTok.end), index: startTok.start };
  }
  return null;
}
