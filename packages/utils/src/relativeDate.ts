/**
 * Resolves relative and explicit date expressions in Latvian and English text to `LocalDate`s.
 *
 * ## Rules (documented, deterministic)
 * - `today` / `tonight` / `šodien` / `šovakar` → today.
 * - `tomorrow` / `rīt` / `rītdien` / `rītvakar` → today + 1; `day after tomorrow` / `parīt` → +2;
 *   `aizparīt` → +3.
 * - **Bare weekday** (`piektdien`, `uz pirmdienu`, `līdz piektdienai`, `by Friday`, `on Monday`):
 *   the NEXT occurrence strictly after today (1–7 days ahead). On a Friday, "piektdien" means
 *   the Friday one week later; to mean today the user says "šodien"/"today".
 *   Prepositions (`uz`, `līdz`, `by`, `on`, `until`, `due`, `for`) do not change the date:
 *   "uz pirmdienu" = due on Monday.
 * - **"this" weekday** (`šo/šajā piektdien`, `this Friday`): the occurrence in the current week
 *   (per `weekStart`) if it is today or later; otherwise the next occurrence (lower confidence).
 * - **"next" weekday** (`nākamajā piektdienā`, `next Friday`, `nākamnedēļ piektdien`): the
 *   occurrence in the NEXT calendar week (per `weekStart`). Confidence 0.7 because people use
 *   it ambiguously; UIs should confirm low-confidence dates.
 * - **"last" weekday** (`pagājušajā piektdienā`, `last Friday`): most recent occurrence strictly
 *   before today.
 * - Offsets: `in 3 days`, `in a week`, `within 2 weeks`, `pēc 3 dienām`, `pēc trim dienām`,
 *   `pēc nedēļas`, `3 dienu laikā` → today + N days / weeks.
 * - `next week` / `nākamnedēļ` / `nākamajā nedēļā` (alone) → first day of next week,
 *   confidence 0.5 (kind `week`).
 * - Explicit: `2026-12-21`, `21.12.2026`, `21.12.26`, `21.12.` (trailing dot) or `21.12`
 *   (two-digit month), `21/12/2026`, `21. decembrī`, `21 December`, `21st of December`,
 *   `December 21(st)(, 2026)`, `2026. gada 21. decembrī`.
 * - Dates **without a year**: this year if on/after today; if it fell within the last 14 days,
 *   this year (confidence 0.6 — probably an overdue item); otherwise next year.
 * - Invalid calendar dates (31.02.) are ignored.
 */
import {
  type IsoWeekday,
  type LocalDate,
  addDaysLocal,
  diffDaysLocal,
  isValidDateParts,
  localDate,
  localDateParts,
  startOfWeekLocal,
  weekdayOf,
} from "./localDate";
import { todayIn } from "./timezone";
import { type Token, tokenize } from "./text";

export type RelativeDateKind = "relative_day" | "weekday" | "offset" | "explicit" | "week";

export interface RelativeDateMatch {
  date: LocalDate;
  /** Exact substring of the (NFC-normalised) input that produced this date. */
  matchedText: string;
  /** Offset of `matchedText` in the NFC-normalised input. */
  index: number;
  /** 0..1 — how sure the resolver is about the interpretation. */
  confidence: number;
  kind: RelativeDateKind;
}

export interface ResolveRelativeDateOptions {
  now: Date;
  timezone: string;
  /** ISO weekday the week starts on (Latvia: 1 = Monday). */
  weekStart?: IsoWeekday | number;
  /** Days in the past a year-less date may lie before it rolls to next year (default 14). */
  pastToleranceDays?: number;
}

interface Ctx {
  today: LocalDate;
  weekStart: number;
  pastToleranceDays: number;
}

interface RawMatch {
  startTok: number;
  endTok: number; // exclusive
  date: LocalDate;
  confidence: number;
  kind: RelativeDateKind;
}

// ---------------------------------------------------------------------------------------------
// Lexicons (folded: lower-case, Latvian diacritics stripped)
// ---------------------------------------------------------------------------------------------

const TODAY = new Set(["today", "tonight", "sodien", "sovakar", "sodienai", "sodienas", "sorit"]);
const TOMORROW = new Set(["tomorrow", "tmrw", "tmr", "rit", "ritdien", "ritvakar", "ritdienai", "ritdienas", "ritrit"]);
const DAY_AFTER = new Set(["parit", "paritdien"]);
const TWO_DAYS_AFTER = new Set(["aizparit"]);

const PREPOSITIONS = new Set(["uz", "lidz", "by", "on", "until", "till", "due", "for", "lidz"]);
const THIS_MODS = new Set(["this", "so", "saja", "si", "sis", "coming", "sonedel"]);
const NEXT_MODS = new Set([
  "next",
  "nakamaja",
  "nakamo",
  "nakama",
  "nakamas",
  "nakamajai",
  "nakosaja",
  "nakoso",
  "nakosa",
  "nakosas",
  "nakamnedel",
  "nakosnedel",
]);
const LAST_MODS = new Set(["last", "previous", "pagajusaja", "pagajuso", "pagajusa", "pagajusas", "iepriekseja"]);

const LV_WEEKDAY_STEMS: Array<[string, IsoWeekday]> = [
  ["pirm", 1],
  ["otr", 2],
  ["tres", 3],
  ["ceturt", 4],
  ["piekt", 5],
  ["sest", 6],
  ["svet", 7],
];
const LV_WEEKDAY_SUFFIXES = new Set(["", "a", "u", "as", "ai", "am"]);

const EN_WEEKDAYS: Record<string, IsoWeekday> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 7,
};
const EN_WEEKDAY_ABBR: Record<string, IsoWeekday> = {
  mon: 1,
  tue: 2,
  tues: 2,
  wed: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  fri: 5,
  sat: 6,
  sun: 7,
};

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  viena: 1,
  vienas: 1,
  vienu: 1,
  vienam: 1,
  divas: 2,
  divam: 2,
  divi: 2,
  diviem: 2,
  tris: 3,
  trim: 3,
  cetras: 4,
  cetram: 4,
  cetri: 4,
  cetriem: 4,
  piecas: 5,
  piecam: 5,
  pieci: 5,
  pieciem: 5,
  sesas: 6,
  sesam: 6,
  sesi: 6,
  septinas: 7,
  septinam: 7,
  astonas: 8,
  astonam: 8,
  devinas: 9,
  devinam: 9,
  desmit: 10,
};

const DAY_UNITS_EN = new Set(["day", "days"]);
const WEEK_UNITS_EN = new Set(["week", "weeks"]);
const DAY_UNITS_LV = new Set(["dienam", "dienas", "diena", "dienu"]);
const WEEK_UNITS_LV = new Set(["nedelam", "nedelas", "nedela", "nedelu"]);

const MONTH_ABBR: Record<string, number> = {
  jan: 1,
  janv: 1,
  feb: 2,
  febr: 2,
  mar: 3,
  apr: 4,
  mai: 5,
  maij: 5,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  okt: 10,
  oct: 10,
  nov: 11,
  dec: 12,
};
const MONTH_STEMS: Array<[string, number]> = [
  ["janvar", 1],
  ["januar", 1],
  ["februar", 2],
  ["mart", 3],
  ["march", 3],
  ["april", 4],
  ["maij", 5],
  ["junij", 6],
  ["june", 6],
  ["julij", 7],
  ["july", 7],
  ["august", 8],
  ["septemb", 9],
  ["oktobr", 10],
  ["octob", 10],
  ["novemb", 11],
  ["decemb", 12],
];
const ORDINAL_SUFFIX = new Set(["st", "nd", "rd", "th"]);

function monthFromToken(tok: Token | undefined): number | null {
  if (!tok || tok.kind !== "word") return null;
  const n = tok.norm;
  if (MONTH_ABBR[n] !== undefined) return MONTH_ABBR[n]!;
  for (const [stem, m] of MONTH_STEMS) {
    if (n.startsWith(stem) && n.length - stem.length <= 4) return m;
  }
  return null;
}

function lvWeekday(tok: Token | undefined): { weekday: IsoWeekday; abbreviated: boolean } | null {
  if (!tok || tok.kind !== "word") return null;
  const n = tok.norm;
  for (const [stem, wd] of LV_WEEKDAY_STEMS) {
    if (!n.startsWith(stem)) continue;
    const rest = n.slice(stem.length);
    if (rest === "d") return { weekday: wd, abbreviated: true };
    if (rest.startsWith("dien") && LV_WEEKDAY_SUFFIXES.has(rest.slice(4))) return { weekday: wd, abbreviated: false };
  }
  return null;
}

function weekdayFromToken(tok: Token | undefined, allowAbbr: boolean): IsoWeekday | null {
  if (!tok || tok.kind !== "word") return null;
  const lv = lvWeekday(tok);
  if (lv) return lv.abbreviated && !allowAbbr ? null : lv.weekday;
  if (EN_WEEKDAYS[tok.norm] !== undefined) return EN_WEEKDAYS[tok.norm]!;
  if (allowAbbr && EN_WEEKDAY_ABBR[tok.norm] !== undefined) return EN_WEEKDAY_ABBR[tok.norm]!;
  return null;
}

function numberFrom(tok: Token | undefined): number | null {
  if (!tok) return null;
  if (tok.kind === "number") return Number(tok.norm);
  if (tok.kind === "word" && NUMBER_WORDS[tok.norm] !== undefined) return NUMBER_WORDS[tok.norm]!;
  return null;
}

const isPunct = (tok: Token | undefined, ch: string): boolean => !!tok && tok.kind === "punct" && tok.norm === ch;
const isWord = (tok: Token | undefined, ...words: string[]): boolean =>
  !!tok && tok.kind === "word" && words.includes(tok.norm);

// ---------------------------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------------------------

function nextOccurrence(today: LocalDate, weekday: number): LocalDate {
  const delta = (weekday - weekdayOf(today) + 7) % 7 || 7;
  return addDaysLocal(today, delta);
}

function weekdayInWeek(weekStartDate: LocalDate, weekday: number, weekStart: number): LocalDate {
  return addDaysLocal(weekStartDate, (weekday - weekStart + 7) % 7);
}

function inferYear(ctx: Ctx, month: number, day: number): { date: LocalDate; confidence: number } | null {
  const { year } = localDateParts(ctx.today);
  if (!isValidDateParts(year, month, day)) {
    // e.g. 29.02 in a non-leap year → try next valid year
    for (let y = year + 1; y <= year + 4; y++) {
      if (isValidDateParts(y, month, day)) return { date: localDate(y, month, day), confidence: 0.8 };
    }
    return null;
  }
  const candidate = localDate(year, month, day);
  const diff = diffDaysLocal(candidate, ctx.today);
  if (diff >= 0) return { date: candidate, confidence: 0.9 };
  if (-diff <= ctx.pastToleranceDays) return { date: candidate, confidence: 0.6 };
  if (!isValidDateParts(year + 1, month, day)) return null;
  return { date: localDate(year + 1, month, day), confidence: 0.85 };
}

function explicitDate(year: number, month: number, day: number): LocalDate | null {
  const y = year < 100 ? 2000 + year : year;
  return isValidDateParts(y, month, day) ? localDate(y, month, day) : null;
}

// ---------------------------------------------------------------------------------------------
// Matchers: (tokens, i, ctx) → match starting exactly at token i
// ---------------------------------------------------------------------------------------------

type Matcher = (toks: Token[], i: number, ctx: Ctx) => RawMatch | null;

const matchRelativeDay: Matcher = (toks, i, ctx) => {
  const t0 = toks[i];
  if (!t0 || t0.kind !== "word") return null;
  // "(the) day after tomorrow"
  let j = i;
  if (isWord(toks[j], "the")) j++;
  if (isWord(toks[j], "day") && isWord(toks[j + 1], "after") && isWord(toks[j + 2], "tomorrow")) {
    return { startTok: i, endTok: j + 3, date: addDaysLocal(ctx.today, 2), confidence: 0.95, kind: "relative_day" };
  }
  if (TODAY.has(t0.norm)) return { startTok: i, endTok: i + 1, date: ctx.today, confidence: 0.95, kind: "relative_day" };
  if (TOMORROW.has(t0.norm))
    return { startTok: i, endTok: i + 1, date: addDaysLocal(ctx.today, 1), confidence: 0.95, kind: "relative_day" };
  if (DAY_AFTER.has(t0.norm))
    return { startTok: i, endTok: i + 1, date: addDaysLocal(ctx.today, 2), confidence: 0.95, kind: "relative_day" };
  if (TWO_DAYS_AFTER.has(t0.norm))
    return { startTok: i, endTok: i + 1, date: addDaysLocal(ctx.today, 3), confidence: 0.9, kind: "relative_day" };
  return null;
};

const matchWeekday: Matcher = (toks, i, ctx) => {
  let j = i;
  let mode: "bare" | "this" | "next" | "last" = "bare";
  const t0 = toks[j];
  if (t0 && t0.kind === "word") {
    if (THIS_MODS.has(t0.norm)) {
      mode = "this";
      j++;
      if (isWord(toks[j], "coming")) j++;
    } else if (NEXT_MODS.has(t0.norm)) {
      mode = "next";
      j++;
      // "nākamās nedēļas piektdienā" / "next week friday"
      if (isWord(toks[j], "nedelas", "nedela", "week", "weeks")) j++;
    } else if (LAST_MODS.has(t0.norm)) {
      mode = "last";
      j++;
    }
  }
  const allowAbbr = mode !== "bare" || (i > 0 && PREPOSITIONS.has(toks[i - 1]?.norm ?? ""));
  const wd = weekdayFromToken(toks[j], allowAbbr);
  if (wd === null) return null;
  let end = j + 1;
  if (isPunct(toks[end], ".") && lvWeekday(toks[j])?.abbreviated) end++;
  const abbreviated = lvWeekday(toks[j])?.abbreviated ?? EN_WEEKDAY_ABBR[toks[j]!.norm] !== undefined;
  const penalty = abbreviated ? 0.05 : 0;
  const today = ctx.today;
  const weekStartDate = startOfWeekLocal(today, ctx.weekStart);
  let date: LocalDate;
  let confidence: number;
  switch (mode) {
    case "bare":
      date = nextOccurrence(today, wd);
      confidence = 0.85;
      break;
    case "this": {
      const inWeek = weekdayInWeek(weekStartDate, wd, ctx.weekStart);
      if (diffDaysLocal(inWeek, today) >= 0) {
        date = inWeek;
        confidence = 0.85;
      } else {
        date = nextOccurrence(today, wd);
        confidence = 0.6;
      }
      break;
    }
    case "next":
      date = weekdayInWeek(addDaysLocal(weekStartDate, 7), wd, ctx.weekStart);
      confidence = 0.7;
      break;
    case "last": {
      const delta = (weekdayOf(today) - wd + 7) % 7 || 7;
      date = addDaysLocal(today, -delta);
      confidence = 0.75;
      break;
    }
  }
  return { startTok: i, endTok: end, date, confidence: confidence - penalty, kind: "weekday" };
};

const matchOffset: Matcher = (toks, i, ctx) => {
  const t0 = toks[i];
  if (!t0) return null;
  // EN: in/within N day(s)/week(s)
  if (isWord(t0, "in", "within")) {
    let j = i + 1;
    let n = numberFrom(toks[j]);
    if (n === null && WEEK_UNITS_EN.has(toks[j]?.norm ?? "")) n = 1; // "within week"? rare
    else j++;
    if (n === null) return null;
    const unit = toks[j]?.norm ?? "";
    if (DAY_UNITS_EN.has(unit))
      return { startTok: i, endTok: j + 1, date: addDaysLocal(ctx.today, n), confidence: 0.9, kind: "offset" };
    if (WEEK_UNITS_EN.has(unit))
      return { startTok: i, endTok: j + 1, date: addDaysLocal(ctx.today, 7 * n), confidence: 0.85, kind: "offset" };
    return null;
  }
  // LV: pēc N dienām/nedēļām, pēc nedēļas, pēc dienas
  if (isWord(t0, "pec")) {
    let j = i + 1;
    let n = numberFrom(toks[j]);
    if (n === null) n = 1;
    else j++;
    const unit = toks[j]?.norm ?? "";
    if (DAY_UNITS_LV.has(unit))
      return { startTok: i, endTok: j + 1, date: addDaysLocal(ctx.today, n), confidence: 0.9, kind: "offset" };
    if (WEEK_UNITS_LV.has(unit))
      return { startTok: i, endTok: j + 1, date: addDaysLocal(ctx.today, 7 * n), confidence: 0.85, kind: "offset" };
    return null;
  }
  // "N days from now" / "N dienu laikā" / "N nedēļu laikā"
  const n = numberFrom(t0);
  if (n !== null && t0.norm !== "a" && t0.norm !== "an") {
    const unit = toks[i + 1]?.norm ?? "";
    const isDay = DAY_UNITS_EN.has(unit) || DAY_UNITS_LV.has(unit);
    const isWeek = WEEK_UNITS_EN.has(unit) || WEEK_UNITS_LV.has(unit);
    if (!isDay && !isWeek) return null;
    const days = isDay ? n : 7 * n;
    if (isWord(toks[i + 2], "from") && isWord(toks[i + 3], "now"))
      return { startTok: i, endTok: i + 4, date: addDaysLocal(ctx.today, days), confidence: 0.9, kind: "offset" };
    if (isWord(toks[i + 2], "laika"))
      return { startTok: i, endTok: i + 3, date: addDaysLocal(ctx.today, days), confidence: 0.85, kind: "offset" };
  }
  return null;
};

const matchWeek: Matcher = (toks, i, ctx) => {
  const t0 = toks[i];
  if (!t0 || t0.kind !== "word") return null;
  const nextWeekStart = addDaysLocal(startOfWeekLocal(ctx.today, ctx.weekStart), 7);
  if (isWord(t0, "nakamnedel", "nakosnedel"))
    return { startTok: i, endTok: i + 1, date: nextWeekStart, confidence: 0.5, kind: "week" };
  if (NEXT_MODS.has(t0.norm) && isWord(toks[i + 1], "week", "nedela", "nedelu", "nedelas"))
    return { startTok: i, endTok: i + 2, date: nextWeekStart, confidence: 0.5, kind: "week" };
  return null;
};

const matchIso: Matcher = (toks, i) => {
  const [y, d1, m, d2, d] = [toks[i], toks[i + 1], toks[i + 2], toks[i + 3], toks[i + 4]];
  if (y?.kind !== "number" || y.raw.length !== 4) return null;
  if (!isPunct(d1, "-") || m?.kind !== "number" || !isPunct(d2, "-") || d?.kind !== "number") return null;
  const date = explicitDate(Number(y.raw), Number(m.raw), Number(d.raw));
  return date ? { startTok: i, endTok: i + 5, date, confidence: 0.99, kind: "explicit" } : null;
};

const DURATION_UNIT_WORDS = new Set(["h", "min", "st", "stunda", "stundas", "stundam", "minutes", "minute", "hours", "hour", "hrs"]);

const matchNumeric: Matcher = (toks, i, ctx) => {
  const [d, s1, m, s2, y] = [toks[i], toks[i + 1], toks[i + 2], toks[i + 3], toks[i + 4]];
  if (d?.kind !== "number" || d.raw.length > 2 || m?.kind !== "number" || m.raw.length > 2) return null;
  const sep = isPunct(s1, ".") ? "." : isPunct(s1, "/") ? "/" : null;
  if (!sep) return null;
  const day = Number(d.raw);
  const month = Number(m.raw);
  // with year: 21.12.2026, 21.12.26, 21/12/2026
  if (isPunct(s2, sep) && y?.kind === "number" && (y.raw.length === 4 || y.raw.length === 2) && y.start === s2!.end) {
    const date = explicitDate(Number(y.raw), month, day);
    if (!date) return null;
    const end = isPunct(toks[i + 5], ".") && toks[i + 5]!.start === y.end ? i + 6 : i + 5;
    return { startTok: i, endTok: end, date, confidence: 0.99, kind: "explicit" };
  }
  if (sep !== ".") return null;
  // tokens must be adjacent ("21.12." not "21. 12.")
  if (s1!.start !== d.end || m.start !== s1!.end) return null;
  const trailingDot = isPunct(s2, ".") && s2!.start === m.end;
  if (!trailingDot) {
    if (m.raw.length !== 2) return null;
    const next = toks[i + 3];
    if (next && next.kind === "word" && DURATION_UNIT_WORDS.has(next.norm)) return null;
    if (next && next.kind === "number") return null;
  }
  const inferred = inferYear(ctx, month, day);
  if (!inferred) return null;
  return {
    startTok: i,
    endTok: trailingDot ? i + 4 : i + 3,
    date: inferred.date,
    confidence: inferred.confidence - (trailingDot ? 0 : 0.05),
    kind: "explicit",
  };
};

/** Optional year after a month name: "2026", ", 2026", "2026." */
function trailingYear(toks: Token[], j: number): { year: number; end: number } | null {
  let k = j;
  if (isPunct(toks[k], ",")) k++;
  const y = toks[k];
  if (y?.kind === "number" && y.raw.length === 4) {
    let end = k + 1;
    if (isPunct(toks[end], ".")) end++;
    if (isWord(toks[end], "gada", "g")) {
      end++;
      if (isPunct(toks[end], ".")) end++;
    }
    return { year: Number(y.raw), end };
  }
  return null;
}

function finishDayMonth(
  ctx: Ctx,
  startTok: number,
  endTok: number,
  day: number,
  month: number,
  year: number | null,
): RawMatch | null {
  if (year !== null) {
    const date = explicitDate(year, month, day);
    return date ? { startTok, endTok, date, confidence: 0.99, kind: "explicit" } : null;
  }
  const inferred = inferYear(ctx, month, day);
  return inferred ? { startTok, endTok, date: inferred.date, confidence: inferred.confidence, kind: "explicit" } : null;
}

/** "21. decembrī", "21 December", "21st of December", "21. dec.", optional year after. */
const matchDayMonthName: Matcher = (toks, i, ctx) => {
  const d = toks[i];
  if (d?.kind !== "number" || d.raw.length > 2) return null;
  let j = i + 1;
  if (isPunct(toks[j], ".")) j++;
  else if (toks[j]?.kind === "word" && ORDINAL_SUFFIX.has(toks[j]!.norm) && toks[j]!.start === d.end) j++;
  if (isWord(toks[j], "of")) j++;
  const month = monthFromToken(toks[j]);
  if (month === null) return null;
  j++;
  if (isPunct(toks[j], ".") && MONTH_ABBR[toks[j - 1]!.norm] !== undefined) j++;
  const y = trailingYear(toks, j);
  return finishDayMonth(ctx, i, y ? y.end : j, Number(d.raw), month, y ? y.year : null);
};

/** "December 21", "Dec 21st, 2026", "decembra 21." */
const matchMonthNameDay: Matcher = (toks, i, ctx) => {
  const month = monthFromToken(toks[i]);
  if (month === null) return null;
  let j = i + 1;
  if (isPunct(toks[j], ".")) j++;
  const d = toks[j];
  if (d?.kind !== "number" || d.raw.length > 2) return null;
  j++;
  if (toks[j]?.kind === "word" && ORDINAL_SUFFIX.has(toks[j]!.norm) && toks[j]!.start === d.end) j++;
  else if (isPunct(toks[j], ".") && !(toks[j + 1]?.kind === "number")) j++;
  const y = trailingYear(toks, j);
  return finishDayMonth(ctx, i, y ? y.end : j, Number(d.raw), month, y ? y.year : null);
};

/** Latvian formal "2026. gada 21. decembrī". */
const matchLvFormal: Matcher = (toks, i, ctx) => {
  const y = toks[i];
  if (y?.kind !== "number" || y.raw.length !== 4) return null;
  let j = i + 1;
  if (isPunct(toks[j], ".")) j++;
  if (!isWord(toks[j], "gada", "g")) return null;
  j++;
  if (isPunct(toks[j], ".")) j++;
  const inner = matchDayMonthName(toks, j, ctx);
  if (!inner) return null;
  const month = localDateParts(inner.date).month;
  const day = localDateParts(inner.date).day;
  return finishDayMonth(ctx, i, inner.endTok, day, month, Number(y.raw));
};

const MATCHERS: Matcher[] = [
  matchLvFormal,
  matchIso,
  matchNumeric,
  matchDayMonthName,
  matchMonthNameDay,
  matchRelativeDay,
  matchWeek,
  matchWeekday,
  matchOffset,
];

/**
 * Finds every date expression in `text`, left to right, without overlaps (the longest match
 * wins at each position). A leading preposition (`uz`, `līdz`, `by`, `on`, …) is included in
 * `matchedText` but does not alter the date.
 */
export function resolveRelativeDate(text: string, options: ResolveRelativeDateOptions): RelativeDateMatch[] {
  const nfc = text.normalize("NFC");
  const toks = tokenize(nfc);
  const ctx: Ctx = {
    today: todayIn(options.timezone, options.now),
    weekStart: options.weekStart ?? 1,
    pastToleranceDays: options.pastToleranceDays ?? 14,
  };
  const out: RelativeDateMatch[] = [];
  let i = 0;
  while (i < toks.length) {
    let best: RawMatch | null = null;
    for (const matcher of MATCHERS) {
      const m = matcher(toks, i, ctx);
      if (m && (!best || m.endTok > best.endTok)) best = m;
    }
    if (!best) {
      i++;
      continue;
    }
    let startTok = best.startTok;
    if (startTok > 0 && toks[startTok - 1]!.kind === "word" && PREPOSITIONS.has(toks[startTok - 1]!.norm)) {
      // include the preceding preposition in matchedText (only if not already consumed)
      const prevEnd = out.length ? out[out.length - 1]!.index + out[out.length - 1]!.matchedText.length : -1;
      if (toks[startTok - 1]!.start >= prevEnd) startTok--;
    }
    const first = toks[startTok]!;
    const last = toks[best.endTok - 1]!;
    out.push({
      date: best.date,
      matchedText: nfc.slice(first.start, last.end),
      index: first.start,
      confidence: Math.round(best.confidence * 100) / 100,
      kind: best.kind,
    });
    i = best.endTok;
  }
  return out;
}

/** Convenience: the single most confident date in `text` (ties → first), or `null`. */
export function resolveFirstDate(text: string, options: ResolveRelativeDateOptions): RelativeDateMatch | null {
  const all = resolveRelativeDate(text, options);
  let best: RelativeDateMatch | null = null;
  for (const m of all) if (!best || m.confidence > best.confidence) best = m;
  return best;
}
