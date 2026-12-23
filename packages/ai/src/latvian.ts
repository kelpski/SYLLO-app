/**
 * Deterministic Latvian/English education lexicon and pre-parser.
 *
 * Used (1) to enrich AI prompts with reliable hints and (2) as a no-AI fallback when the model is
 * unavailable. It never invents data: every hint carries the exact text it was derived from.
 * Matching runs on a "folded" copy of the text (lower-case, diacritics removed, same length) so
 * "Matemātikā", "matematika" and "MATEMĀTIKA" all match.
 */
import type { TaskType } from "@syllo/types";

// ── Folding ──────────────────────────────────────────────────────────────────

/** Lower-cases and strips diacritics char-by-char, preserving string length/offsets. */
export function fold(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const base = lower.normalize("NFD").replace(/\p{M}/gu, "");
    const pick = base.length === ch.length ? base : lower.length === ch.length ? lower : ch;
    out += pick;
  }
  return out;
}

const L = "\\p{L}\\p{N}";
/** Unicode-aware "word start" / "word end" guards. */
const WS = `(?<![${L}])`;
const WE = `(?![${L}])`;

function re(source: string, flags = "giu"): RegExp {
  return new RegExp(source, flags);
}

export type DetectedLanguage = "lv" | "en" | "mixed" | "unknown";

export function detectLanguage(text: string): DetectedLanguage {
  const lvChars = (text.match(/[āčēģīķļņšūž]/giu) ?? []).length;
  const f = fold(text);
  const lvWords = (f.match(re(`${WS}(un|uz|par|ir|lidz|jaizpilda|jaizlasa|rit|ritdien|sodien|majas|darbs|uzdevum\\w*|lpp|nedel\\w*|stunda\\w*)${WE}`)) ?? []).length;
  const enWords = (f.match(re(`${WS}(the|and|on|by|my|have|tomorrow|today|test|homework|finish|due|next|page|exercise\\w*|i)${WE}`)) ?? []).length;
  const lv = lvChars + lvWords * 2;
  const en = enWords * 2;
  if (lv === 0 && en === 0) return "unknown";
  if (lv > 0 && en > 0 && Math.min(lv, en) / Math.max(lv, en) > 0.5) return "mixed";
  return lv >= en ? "lv" : "en";
}

// ── Task types ───────────────────────────────────────────────────────────────

interface TaskTypeRule {
  taskType: TaskType;
  /** Pattern on folded text. */
  pattern: RegExp;
  /** Higher wins when several rules match (specific beats generic). */
  weight: number;
  /** Pattern must also match the ORIGINAL text (for case-sensitive abbreviations). */
  originalPattern?: RegExp;
}

const TASK_TYPE_RULES: TaskTypeRule[] = [
  // Research / projects
  { taskType: "research_project", pattern: re(`${WS}zpd${WE}`), weight: 95 },
  { taskType: "research_project", pattern: re(`${WS}zinatniski\\s+petniecisk\\w*(\\s+darb\\w*)?`), weight: 95 },
  { taskType: "research_project", pattern: re(`${WS}petniecisk\\w*\\s+darb\\w*`), weight: 85 },
  { taskType: "group_project", pattern: re(`${WS}(grupu|grupas|kopīg|kopig)\\w*\\s+(projekt|darb)\\w*`), weight: 90 },
  { taskType: "group_project", pattern: re(`${WS}group\\s+(project|work|assignment)s?${WE}`), weight: 90 },
  { taskType: "research_project", pattern: re(`${WS}projekt\\w*\\s+darb\\w*`), weight: 80 },
  { taskType: "research_project", pattern: re(`${WS}(research\\s+(project|paper)|projekts|projektu|projekta|projekt[aā]|project)${WE}`), weight: 60 },
  // Assessments
  { taskType: "exam", pattern: re(`${WS}(valsts\\s+parbaudes\\s+darb\\w*|centralizet\\w*\\s+eksamen\\w*)`), weight: 98 },
  { taskType: "exam", pattern: re(`${WS}ce${WE}`), originalPattern: /(?<![\p{L}\p{N}])CE(?![\p{L}])/u, weight: 70 },
  { taskType: "exam", pattern: re(`${WS}(eksamen\\w*|exams?|examination|final\\s+exam)${WE}`), weight: 88 },
  { taskType: "summative_assessment", pattern: re(`${WS}(ieskait\\w*|summativ\\w*|summative|nobeiguma\\s+darb\\w*|noslegum\\w*\\s+darb\\w*)`), weight: 90 },
  { taskType: "formative_assessment", pattern: re(`${WS}(fd|formativ\\w*|formative(\\s+assessment)?)${WE}`), weight: 90 },
  { taskType: "test", pattern: re(`${WS}(parbaudes\\s+darb\\w*|parbaudes${WE}|parbaudijum\\w*|kontroldarb\\w*|diagnosticejos\\w*\\s+darb\\w*|pd|kd|tests?|testu|testa|testam|quiz(zes)?|ieskaites\\s+tests)${WE}`), weight: 85 },
  // Presentations
  { taskType: "presentation", pattern: re(`${WS}(prezentacij\\w*|presentation\\w*|present${WE}|uzstasan\\w*|referat\\w*\\s+prezent\\w*)`), weight: 88 },
  // Practical work
  { taskType: "practical_work", pattern: re(`${WS}(laboratorijas\\s+darb\\w*|lab(oratory)?\\s+(work|report|practical)|lab\\s+darb\\w*|praktisk\\w*\\s+darb\\w*|practical(\\s+work)?|lab${WE}|ld${WE})`), weight: 88 },
  // Reading
  { taskType: "reading", pattern: re(`${WS}(majas\\s+lasisan\\w*|lasisan\\w*|izlasit\\w*|jaizlasa|izlasi${WE}|read(ing)?${WE}|read\\s+chapter)`), weight: 70 },
  // Revision
  { taskType: "revision", pattern: re(`${WS}(atkartosan\\w*|atkartot\\w*|atkarto${WE}|revis(e|ion|ing)|review\\s+for|study\\s+for|macities\\s+uz)`), weight: 65 },
  // Written assignments
  { taskType: "assignment", pattern: re(`${WS}(eses\\w*|esej\\w*|essays?|domrakst\\w*|referat\\w*|radosais\\s+darbs|rados\\w*\\s+darb\\w*|assignment\\w*|report${WE}|vestul\\w*|letter${WE})`), weight: 60 },
  // Homework
  { taskType: "homework", pattern: re(`${WS}(majasdarb\\w*|majas\\s+darb\\w*|md|homework|hw|majasdarbs|jaizpilda|izpildit\\w*|uzdevum\\w*|uzd\\.|vingrinajum\\w*|vingr\\.|exercises?|worksheet\\w*|darba\\s+lap\\w*)`), weight: 50 },
];

export interface TaskTypeMatch {
  taskType: TaskType;
  /** Exact substring of the original text that matched. */
  matched: string;
  index: number;
  confidence: number;
}

export function detectTaskType(text: string): TaskTypeMatch | null {
  const folded = fold(text);
  let best: (TaskTypeMatch & { weight: number }) | null = null;
  for (const rule of TASK_TYPE_RULES) {
    rule.pattern.lastIndex = 0;
    for (const m of folded.matchAll(rule.pattern)) {
      const index = m.index ?? 0;
      const matched = text.slice(index, index + m[0].length);
      if (rule.originalPattern && !rule.originalPattern.test(matched)) continue;
      const candidate = { taskType: rule.taskType, matched, index, weight: rule.weight, confidence: Math.min(0.95, rule.weight / 100) };
      if (!best || candidate.weight > best.weight || (candidate.weight === best.weight && index < best.index)) best = candidate;
    }
  }
  if (!best) return null;
  // "atkārtošana pirms ieskaites" / "study for the test" → the task itself is revision.
  if (["test", "formative_assessment", "summative_assessment", "exam"].includes(best.taskType)) {
    const revision = TASK_TYPE_RULES.find((r) => r.taskType === "revision")!;
    revision.pattern.lastIndex = 0;
    const rm = revision.pattern.exec(folded);
    if (rm && (rm.index ?? 0) < best.index) {
      const between = folded.slice((rm.index ?? 0) + rm[0].length, best.index);
      if (/^\s*(pirms|before|for|uz)?\s*(the|a|nakam\w*|next)?\s*$/u.test(between) || /^(\s*\S+){0,3}\s*$/u.test(between)) {
        return { taskType: "revision", matched: text.slice(rm.index, rm.index + rm[0].length), index: rm.index, confidence: 0.75 };
      }
    }
  }
  const { weight: _w, ...rest } = best;
  return rest;
}

// ── Subjects ─────────────────────────────────────────────────────────────────

export const SUBJECT_KEYS = [
  "mathematics",
  "latvian",
  "english",
  "biology",
  "physics",
  "chemistry",
  "literature",
  "economics",
  "history",
  "computer_science",
  "russian",
  "german",
  "french",
  "geography",
  "sports",
  "music",
  "visual_arts",
  "social_studies",
  "natural_science",
  "design_technology",
  "programming",
  "psychology",
  "philosophy",
  "theatre",
  "health",
  "engineering",
  "politics",
  "culture",
] as const;
export type SubjectKey = (typeof SUBJECT_KEYS)[number];

export interface SubjectLexiconEntry {
  key: SubjectKey;
  lv: string;
  en: string;
  /** Patterns on folded text. */
  patterns: RegExp[];
}

const S = (source: string) => re(`${WS}(?:${source})`);

export const SUBJECT_LEXICON: SubjectLexiconEntry[] = [
  { key: "mathematics", lv: "Matemātika", en: "Mathematics", patterns: [S(`matematik\\w*|matem\\.?${WE}|mat\\.|maths?${WE}|mathematics|algebr\\w*|geometrij\\w*|geometry`)] },
  { key: "latvian", lv: "Latviešu valoda", en: "Latvian", patterns: [S(`latviesu\\s+val\\w*\\.?|latv\\.\\s*val\\.?|latv\\.?\\s*v\\.|latvian(\\s+language)?${WE}|latviesu${WE}|latv\\.`)] },
  { key: "english", lv: "Angļu valoda", en: "English", patterns: [S(`anglu\\s+val\\w*\\.?|anglu\\s+v\\.|angl\\.|anglu${WE}|english${WE}`)] },
  { key: "russian", lv: "Krievu valoda", en: "Russian", patterns: [S(`krievu\\s+val\\w*\\.?|kriev\\.|krievu${WE}|russian${WE}`)] },
  { key: "german", lv: "Vācu valoda", en: "German", patterns: [S(`vacu\\s+val\\w*\\.?|vacu${WE}|german${WE}`)] },
  { key: "french", lv: "Franču valoda", en: "French", patterns: [S(`francu\\s+val\\w*\\.?|francu${WE}|french${WE}`)] },
  { key: "biology", lv: "Bioloģija", en: "Biology", patterns: [S(`biologij\\w*|biol?\\.|bio${WE}|biology`)] },
  { key: "physics", lv: "Fizika", en: "Physics", patterns: [S(`fizik\\w*|fiz\\.|physics`)] },
  { key: "chemistry", lv: "Ķīmija", en: "Chemistry", patterns: [S(`kimij\\w*|kim\\.|chem(istry|\\.)`)] },
  { key: "literature", lv: "Literatūra", en: "Literature", patterns: [S(`literatur\\w*|lit\\.|literature`)] },
  { key: "economics", lv: "Ekonomika", en: "Economics", patterns: [S(`ekonomik\\w*|ekon\\.|economics`)] },
  { key: "history", lv: "Vēsture", en: "History", patterns: [S(`vestur\\w*|vest\\.|history|latvijas\\s+un\\s+pasaules\\s+vestur\\w*`)] },
  { key: "computer_science", lv: "Datorika", en: "Computer science", patterns: [S(`datorik\\w*|dator\\.|informatik\\w*|inf\\.|computer\\s+science|computing|informatics|${"it"}${WE}`)] },
  { key: "programming", lv: "Programmēšana", en: "Programming", patterns: [S(`programmesan\\w*|programming|coding`)] },
  { key: "geography", lv: "Ģeogrāfija", en: "Geography", patterns: [S(`geografij\\w*|geogr\\.|geography`)] },
  { key: "sports", lv: "Sports un veselība", en: "Sports", patterns: [S(`sports${WE}|sporta${WE}|sporta\\s+stund\\w*|sports\\s+un\\s+veseliba|sport${WE}|physical\\s+education|p\\.?e\\.${WE}`)] },
  { key: "music", lv: "Mūzika", en: "Music", patterns: [S(`muzik\\w*|music${WE}`)] },
  { key: "visual_arts", lv: "Vizuālā māksla", en: "Visual arts", patterns: [S(`vizual\\w*\\s+mak\\w*|zimesan\\w*|visual\\s+arts?|art\\s+class`)] },
  { key: "theatre", lv: "Teātra māksla", en: "Theatre", patterns: [S(`teatra\\s+mak\\w*|teatr\\w*|theat(re|er)`)] },
  { key: "social_studies", lv: "Sociālās zinības", en: "Social studies", patterns: [S(`socialas\\s+zinib\\w*|soc\\.\\s*zin\\.?|social\\s+studies|socialas\\s+zinatnes`)] },
  { key: "natural_science", lv: "Dabaszinības", en: "Natural science", patterns: [S(`dabaszin\\w*|dabaszinatn\\w*|natural\\s+science|science${WE}`)] },
  { key: "design_technology", lv: "Dizains un tehnoloģijas", en: "Design and technology", patterns: [S(`dizains\\s+un\\s+tehnologij\\w*|dizain\\w*|design\\s+(and|&)\\s+technology|tehnologij\\w*`)] },
  { key: "engineering", lv: "Inženierzinības", en: "Engineering", patterns: [S(`inzenierzin\\w*|engineering`)] },
  { key: "psychology", lv: "Psiholoģija", en: "Psychology", patterns: [S(`psihologij\\w*|psychology`)] },
  { key: "philosophy", lv: "Filozofija", en: "Philosophy", patterns: [S(`filozofij\\w*|philosophy`)] },
  { key: "politics", lv: "Politika un tiesības", en: "Politics and law", patterns: [S(`politika\\s+un\\s+tiesib\\w*|politik\\w*|politics`)] },
  { key: "culture", lv: "Kultūras pamati", en: "Culture", patterns: [S(`kulturas\\s+pamat\\w*|kulturas\\s+vestur\\w*|kulturolog\\w*|culture`)] },
  { key: "health", lv: "Veselības mācība", en: "Health education", patterns: [S(`veselibas\\s+macib\\w*|health\\s+education`)] },
];

export interface KnownSubject {
  id: string;
  name: string;
  /** Optional user-defined aliases ("matene", "fiz"). */
  aliases?: readonly string[];
}

export interface SubjectMatch {
  key: SubjectKey | null;
  /** Matched user subject when a known subject list was supplied. */
  subjectId: string | null;
  /** Display name: the user's subject name when matched, otherwise the canonical name. */
  name: string;
  matched: string;
  index: number;
  confidence: number;
}

/** Canonical key for a free-form subject name ("Matemātika", "maths", "mat.") or null. */
export function normaliseSubjectName(name: string): SubjectKey | null {
  const folded = fold(name.trim());
  for (const entry of SUBJECT_LEXICON) {
    for (const p of entry.patterns) {
      p.lastIndex = 0;
      if (p.test(folded)) return entry.key;
    }
  }
  return null;
}

/** Finds the subject mentioned in `text`, preferring the student's own subject list. */
export function detectSubject(text: string, knownSubjects: readonly KnownSubject[] = []): SubjectMatch | null {
  const folded = fold(text);
  // 1) Exact user subject names / aliases (longest first).
  const userNeedles = knownSubjects
    .flatMap((s) => [s.name, ...(s.aliases ?? [])].map((n) => ({ s, needle: fold(n.trim()) })))
    .filter((x) => x.needle.length >= 2)
    .sort((a, b) => b.needle.length - a.needle.length);
  for (const { s, needle } of userNeedles) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = re(`${WS}${escaped}`).exec(folded);
    if (m) {
      return { key: normaliseSubjectName(s.name), subjectId: s.id, name: s.name, matched: text.slice(m.index, m.index + m[0].length), index: m.index, confidence: 0.95 };
    }
  }
  // 2) Lexicon match, mapped back onto a known subject with the same canonical key.
  let best: SubjectMatch | null = null;
  for (const entry of SUBJECT_LEXICON) {
    for (const p of entry.patterns) {
      p.lastIndex = 0;
      const m = p.exec(folded);
      if (!m) continue;
      const len = m[0].length;
      if (best && (best.matched.length > len || (best.matched.length === len && best.index <= m.index))) continue;
      const known = knownSubjects.find((s) => normaliseSubjectName(s.name) === entry.key);
      best = {
        key: entry.key,
        subjectId: known?.id ?? null,
        name: known?.name ?? entry.lv,
        matched: text.slice(m.index, m.index + len),
        index: m.index,
        confidence: known ? 0.9 : len <= 4 ? 0.6 : 0.8,
      };
    }
  }
  return best;
}

export function subjectDisplayName(key: SubjectKey, locale: "lv" | "en"): string {
  const entry = SUBJECT_LEXICON.find((e) => e.key === key);
  return entry ? entry[locale] : key;
}

// ── Textbook references ──────────────────────────────────────────────────────

export type TextbookReferenceKind = "page" | "exercise" | "chapter" | "paragraph";

export interface TextbookReference {
  kind: TextbookReferenceKind;
  /** All referenced numbers, ranges expanded (max 50). */
  numbers: number[];
  /** Exact original text. */
  raw: string;
}

const NUM_LIST = String.raw`\d{1,4}\.?(?:\s*[-–—]\s*\d{1,4}\.?)?(?:\s*(?:,|un|and|&|\+)\s*\d{1,4}\.?(?:\s*[-–—]\s*\d{1,4}\.?)?)*`;

const REF_RULES: Array<{ kind: TextbookReferenceKind; pattern: RegExp; numberGroup: number }> = [
  // number-first (Latvian style): "87. lpp.", "87.–89. lpp", "5. un 6. uzdevums", "5.-7. vingr."
  { kind: "page", pattern: re(`(${NUM_LIST})\\s*(?:lpp\\.?|lappus\\w*)`), numberGroup: 1 },
  { kind: "exercise", pattern: re(`(${NUM_LIST})\\s*(?:uzdevum\\w*|uzd\\.?|vingrinajum\\w*|vingr\\.?)`), numberGroup: 1 },
  { kind: "chapter", pattern: re(`(${NUM_LIST})\\s*(?:nodal\\w*|temat\\w*)`), numberGroup: 1 },
  { kind: "paragraph", pattern: re(`(${NUM_LIST})\\s*(?:paragraf\\w*|§)`), numberGroup: 1 },
  // keyword-first: "lpp. 87", "page 87", "pp. 87-89", "exercise 5 and 6", "uzd. 5", "Nr. 3", "§ 12"
  { kind: "page", pattern: re(`${WS}(?:lpp\\.?|lappuse\\w*|pages?|pp?\\.|pg\\.?)\\s*(${NUM_LIST})`), numberGroup: 1 },
  { kind: "exercise", pattern: re(`${WS}(?:uzdevum\\w*|uzd\\.?|vingr\\.?|exercises?|ex\\.|tasks?|problems?|questions?|nr\\.)\\s*(${NUM_LIST})`), numberGroup: 1 },
  { kind: "chapter", pattern: re(`${WS}(?:chapters?|ch\\.|nodal\\w*)\\s*(${NUM_LIST})`), numberGroup: 1 },
  { kind: "paragraph", pattern: re(`(?:§|paragraphs?)\\s*(${NUM_LIST})`), numberGroup: 1 },
];

function expandNumberList(list: string): number[] {
  const out: number[] = [];
  const parts = list.split(/\s*(?:,|\bun\b|\band\b|&|\+)\s*/u);
  for (const part of parts) {
    const range = part.match(/(\d{1,4})\.?\s*[-–—]\s*(\d{1,4})/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (b >= a && b - a <= 50) for (let n = a; n <= b; n++) out.push(n);
      else out.push(a, b);
      continue;
    }
    const single = part.match(/(\d{1,4})/);
    if (single) out.push(Number(single[1]));
  }
  return [...new Set(out)].slice(0, 50);
}

export function extractTextbookReferences(text: string): TextbookReference[] {
  const folded = fold(text);
  const found: Array<TextbookReference & { start: number; end: number }> = [];
  for (const rule of REF_RULES) {
    rule.pattern.lastIndex = 0;
    for (const m of folded.matchAll(rule.pattern)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (found.some((f) => start < f.end && end > f.start)) continue; // overlapping, earlier rule wins
      const list = m[rule.numberGroup] ?? "";
      const numbers = expandNumberList(list);
      if (numbers.length === 0) continue;
      // Ignore things like times ("14.30") or dates ("12.01.") misread as page numbers.
      if (/^\d{1,2}\.\d{2}\.?$/.test(list.trim())) continue;
      found.push({ kind: rule.kind, numbers, raw: text.slice(start, end).trim(), start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start).map(({ start: _s, end: _e, ...ref }) => ref);
}

/** Human-friendly Latvian/English rendering, e.g. "87. lpp., 5. un 6. uzdevums". */
export function formatTextbookReferences(refs: readonly TextbookReference[], locale: "lv" | "en"): string {
  const join = (nums: number[]) => {
    if (locale === "lv") {
      const items = nums.map((n) => `${n}.`);
      return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} un ${items[items.length - 1]}`;
    }
    return nums.length <= 1 ? nums.join("") : `${nums.slice(0, -1).join(", ")} and ${nums[nums.length - 1]}`;
  };
  return refs
    .map((r) => {
      if (locale === "lv") {
        switch (r.kind) {
          case "page":
            return `${join(r.numbers)} lpp.`;
          case "exercise":
            return `${join(r.numbers)} uzdevums`;
          case "chapter":
            return `${join(r.numbers)} nodaļa`;
          case "paragraph":
            return `§ ${r.numbers.join(", ")}`;
        }
      }
      const plural = r.numbers.length > 1;
      switch (r.kind) {
        case "page":
          return `${plural ? "pages" : "page"} ${join(r.numbers)}`;
        case "exercise":
          return `${plural ? "exercises" : "exercise"} ${join(r.numbers)}`;
        case "chapter":
          return `${plural ? "chapters" : "chapter"} ${join(r.numbers)}`;
        case "paragraph":
          return `§ ${r.numbers.join(", ")}`;
      }
    })
    .join(", ");
}

// ── Date & time hints ────────────────────────────────────────────────────────

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type DateHint =
  | { kind: "today" | "tomorrow" | "day_after_tomorrow"; raw: string; role: DateRoleHint }
  | { kind: "weekday"; weekday: IsoWeekday; next: boolean; raw: string; role: DateRoleHint }
  | { kind: "next_week" | "this_week"; raw: string; role: DateRoleHint }
  | { kind: "in_days"; days: number; raw: string; role: DateRoleHint }
  | { kind: "absolute"; day: number; month: number; year: number | null; raw: string; role: DateRoleHint };

/** "due" = deadline wording (uz/līdz/by/due); "on" = the day something happens; "unknown". */
export type DateRoleHint = "due" | "on" | "unknown";

const WEEKDAYS_LV: Array<[string, IsoWeekday]> = [
  ["pirmdien", 1],
  ["otrdien", 2],
  ["tresdien", 3],
  ["ceturtdien", 4],
  ["piektdien", 5],
  ["sestdien", 6],
  ["svetdien", 7],
];
const WEEKDAYS_EN: Array<[string, IsoWeekday]> = [
  ["monday", 1],
  ["tuesday", 2],
  ["wednesday", 3],
  ["thursday", 4],
  ["friday", 5],
  ["saturday", 6],
  ["sunday", 7],
];
const MONTHS: Array<[RegExp, number]> = [
  [/^(janvar\w*|jan(uary)?\.?)$/u, 1],
  [/^(februar\w*|feb(ruary)?\.?)$/u, 2],
  [/^(mart\w*|mar(ch)?\.?)$/u, 3],
  [/^(april\w*|apr\.?)$/u, 4],
  [/^(maij\w*|may)$/u, 5],
  [/^(jumij\w*|junij\w*|june?\.?)$/u, 6],
  [/^(julij\w*|july?\.?)$/u, 7],
  [/^(august\w*|aug\.?)$/u, 8],
  [/^(septembr\w*|sept?(ember)?\.?)$/u, 9],
  [/^(oktobr\w*|oct(ober)?\.?|okt\.?)$/u, 10],
  [/^(novembr\w*|nov(ember)?\.?)$/u, 11],
  [/^(decembr\w*|dec(ember)?\.?)$/u, 12],
];

const DUE_PREFIX = re(`(?:${WS}(?:uz|lidz|by|due|before|until|termins|deadline|nodot|jaiesniedz|iesniegt)\\s*:?\\s*(?:the\\s+|next\\s+|nakam\\w*\\s+)?)$`);
const ON_PREFIX = re(`(?:${WS}(?:on|this|sis|so)\\s+)$`);

function roleBefore(folded: string, index: number): DateRoleHint {
  const before = folded.slice(Math.max(0, index - 28), index);
  DUE_PREFIX.lastIndex = 0;
  ON_PREFIX.lastIndex = 0;
  if (DUE_PREFIX.test(before)) return "due";
  if (ON_PREFIX.test(before)) return "on";
  return "unknown";
}

function monthFromWord(word: string): number | null {
  for (const [p, m] of MONTHS) if (p.test(word)) return m;
  return null;
}

export function extractDateHints(text: string): DateHint[] {
  const f = fold(text);
  const hints: Array<DateHint & { index: number }> = [];
  const push = (h: DateHint, index: number) => {
    if (!hints.some((x) => x.index === index)) hints.push({ ...h, index });
  };
  const raw = (i: number, len: number) => text.slice(i, i + len);

  for (const m of f.matchAll(re(`${WS}(parit|paritdien\\w*|day\\s+after\\s+tomorrow|aizparit)${WE}`))) {
    push({ kind: "day_after_tomorrow", raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}(rit|ritdien\\w*|tomorrow|tmrw|tmr)${WE}`))) {
    // "rīt" vs "rīts" (morning) is handled by the word-end guard.
    if (/after\s+$/.test(f.slice(Math.max(0, m.index! - 7), m.index!))) continue;
    push({ kind: "tomorrow", raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}(sodien|today|tonight|sovakar)${WE}`))) {
    push({ kind: "today", raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}(nakamnedel|nakamaja\\s+nedela|nakamo\\s+nedelu|next\\s+week)${WE}`))) {
    push({ kind: "next_week", raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}(sonedel|saja\\s+nedela|this\\s+week)${WE}`))) {
    push({ kind: "this_week", raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}(?:in|pec)\\s+(\\d{1,2}|divam|trim|cetram|piecam|two|three|four|five)\\s+(dien\\w*|days?|nedel\\w*|weeks?)${WE}`))) {
    const words: Record<string, number> = { divam: 2, trim: 3, cetram: 4, piecam: 5, two: 2, three: 3, four: 4, five: 5 };
    const n = Number.isFinite(Number(m[1])) ? Number(m[1]) : (words[m[1]!] ?? 0);
    const days = /^(nedel|week)/.test(m[2]!) ? n * 7 : n;
    if (days > 0) push({ kind: "in_days", days, raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  // Weekdays — Latvian ("piektdien", "uz piektdienu", "līdz piektdienai", "nākamajā piektdienā").
  for (const [stem, weekday] of WEEKDAYS_LV) {
    for (const m of f.matchAll(re(`${WS}(nakamaja\\s+|nakamo\\s+)?${stem}\\w*`))) {
      const word = m[0];
      const role: DateRoleHint = /(dienu|dienai)$/.test(word) ? "due" : roleBefore(f, m.index!);
      push({ kind: "weekday", weekday, next: Boolean(m[1]), raw: raw(m.index!, word.length), role }, m.index!);
    }
  }
  for (const [name, weekday] of WEEKDAYS_EN) {
    for (const m of f.matchAll(re(`${WS}(next\\s+)?${name}${WE}`))) {
      push({ kind: "weekday", weekday, next: Boolean(m[1]), raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
    }
  }
  // Absolute: 2027-01-12, 12.01.2027, 12.01., 12/01
  for (const m of f.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    push({ kind: "absolute", year: Number(m[1]), month: Number(m[2]), day: Number(m[3]), raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(/(?<![\d.:])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\.?(?![\d:]|\s*(?:lpp|uzd|vingr))/g)) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    // "14.30" is far more likely a time than 14 March (no month 30) — rejected above by month check.
    const yr = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    push({ kind: "absolute", day, month, year: yr, raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  // "12. janvārī", "12 January", "January 12"
  for (const m of f.matchAll(re(`(?<!\\d)(\\d{1,2})\\.?\\s+([a-z]{3,10}\\.?)(?:\\s+(\\d{4}))?`))) {
    const month = monthFromWord(m[2]!);
    if (!month) continue;
    const day = Number(m[1]);
    if (day < 1 || day > 31) continue;
    push({ kind: "absolute", day, month, year: m[3] ? Number(m[3]) : null, raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  for (const m of f.matchAll(re(`${WS}([a-z]{3,9}\\.?)\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${WE}`))) {
    const month = monthFromWord(m[1]!);
    if (!month) continue;
    const day = Number(m[2]);
    if (day < 1 || day > 31) continue;
    push({ kind: "absolute", day, month, year: m[3] ? Number(m[3]) : null, raw: raw(m.index!, m[0].length), role: roleBefore(f, m.index!) }, m.index!);
  }
  return hints.sort((a, b) => a.index - b.index).map(({ index: _i, ...h }) => h as DateHint);
}

export interface TimeHint {
  /** "HH:MM" 24h. */
  time: string | null;
  /** Lesson number ("3. stundā" = 3rd lesson) when the text refers to a lesson slot. */
  lessonNumber: number | null;
  raw: string;
}

export function extractTimeHint(text: string): TimeHint | null {
  const f = fold(text);
  const lesson = re(`(?<!\\d)(\\d{1,2})\\.\\s*(stund\\w*)|${WS}(\\d{1,2})(?:st|nd|rd|th)\\s+(lesson|period)`).exec(f);
  if (lesson) {
    const n = Number(lesson[1] ?? lesson[3]);
    if (n >= 0 && n <= 12) return { time: null, lessonNumber: n, raw: text.slice(lesson.index, lesson.index + lesson[0].length) };
  }
  const hm = re(`(?:${WS}(?:plkst\\.?|pulksten\\w*|at|no)\\s*)?(?<![\\d.])([01]?\\d|2[0-3])[:.]([0-5]\\d)(?![\\d.])(?!\\s*(?:lpp|uzd))`).exec(f);
  if (hm) {
    const hh = hm[1]!.padStart(2, "0");
    // A bare "12.01" could be a date; only accept "." separators with a time keyword.
    const usesDot = f.slice(hm.index, hm.index + hm[0].length).includes(".") && !/[:]/.test(hm[0]);
    if (!usesDot || /plkst|pulksten|at\s|no\s/.test(hm[0])) {
      return { time: `${hh}:${hm[2]}`, lessonNumber: null, raw: text.slice(hm.index, hm.index + hm[0].length).trim() };
    }
  }
  const ampm = re(`${WS}(?:at\\s+)?(1[0-2]|0?[1-9])(?::([0-5]\\d))?\\s*(am|pm)${WE}`).exec(f);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (ampm[3] === "pm") h += 12;
    return { time: `${String(h).padStart(2, "0")}:${ampm[2] ?? "00"}`, lessonNumber: null, raw: text.slice(ampm.index, ampm.index + ampm[0].length).trim() };
  }
  return null;
}

// ── Local relative-date resolver (calendar dates only; no time zone maths needed) ─────────

/** Parses 'YYYY-MM-DD' into a UTC-midnight Date used purely for calendar arithmetic. */
function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}
function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function addDays(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}
function isoWeekday(iso: string): IsoWeekday {
  const wd = parseIsoDate(iso).getUTCDay();
  return (wd === 0 ? 7 : wd) as IsoWeekday;
}

/**
 * Resolves a date hint against the student's local "today" (YYYY-MM-DD in their time zone).
 * Weekday semantics (documented): "piektdien"/"Friday" = the next occurrence strictly after
 * today unless today is that day and the role is "on"; "next Friday"/"nākamajā piektdienā" =
 * the occurrence in the following calendar week (Mon-based). Absolute dates without a year roll
 * over to next year when more than ~2 months in the past (school-year friendly).
 */
export function resolveDateHint(hint: DateHint, today: string): string | null {
  switch (hint.kind) {
    case "today":
      return today;
    case "tomorrow":
      return addDays(today, 1);
    case "day_after_tomorrow":
      return addDays(today, 2);
    case "in_days":
      return addDays(today, hint.days);
    case "this_week":
      return null; // a week, not a date — caller must ask
    case "next_week":
      return null;
    case "weekday": {
      const current = isoWeekday(today);
      if (hint.next) {
        const startOfNextWeek = addDays(today, 8 - current);
        return addDays(startOfNextWeek, hint.weekday - 1);
      }
      let delta = (hint.weekday - current + 7) % 7;
      if (delta === 0 && hint.role !== "on") delta = 7;
      return addDays(today, delta);
    }
    case "absolute": {
      const [ty] = today.split("-").map(Number) as [number];
      let year = hint.year ?? ty;
      const pad = (n: number) => String(n).padStart(2, "0");
      let candidate = `${year}-${pad(hint.month)}-${pad(hint.day)}`;
      const check = parseIsoDate(candidate);
      if (check.getUTCMonth() + 1 !== hint.month) return null; // e.g. 31.02.
      if (hint.year === null && parseIsoDate(candidate).getTime() < parseIsoDate(addDays(today, -60)).getTime()) {
        year += 1;
        candidate = `${year}-${pad(hint.month)}-${pad(hint.day)}`;
      }
      return candidate;
    }
  }
}

// ── Topics ───────────────────────────────────────────────────────────────────

const DATE_WORDS = re(`${WS}(rit|ritdien\\w*|parit|paritdien\\w*|sodien|pirmdien\\w*|otrdien\\w*|tresdien\\w*|ceturtdien\\w*|piektdien\\w*|sestdien\\w*|svetdien\\w*|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\\s+week|nakam\\w*)${WE}`);

export function extractTopics(text: string): string[] {
  const f = fold(text);
  const topics: string[] = [];
  const patterns = [
    re(`${WS}(?:par|tema|temats|tēma|topic|about|on|covering)\\s*:?\\s+([^.,;!?\\n]{2,80})`),
  ];
  for (const p of patterns) {
    for (const m of f.matchAll(p)) {
      const start = (m.index ?? 0) + m[0].length - m[1]!.length;
      let topic = text.slice(start, start + m[1]!.length);
      // cut off trailing date/time words: "trigonometry tomorrow" → "trigonometry"
      const foldedTopic = fold(topic);
      DATE_WORDS.lastIndex = 0;
      const dm = DATE_WORDS.exec(foldedTopic);
      if (dm) topic = topic.slice(0, dm.index);
      topic = topic.replace(/\s+(by|until|līdz|uz|for|in|un|and)\s*$/iu, "").trim();
      if (topic.length < 2) continue;
      // "on Friday" etc. are not topics
      if (DATE_WORDS.test(fold(topic))) continue;
      topics.push(topic);
    }
  }
  return [...new Set(topics)];
}

// ── Pre-parser ───────────────────────────────────────────────────────────────

export interface PreParseResult {
  language: DetectedLanguage;
  taskType: TaskTypeMatch | null;
  subject: SubjectMatch | null;
  textbookReferences: TextbookReference[];
  dateHints: DateHint[];
  /** First hint resolved with the local resolver when `today` was supplied. */
  resolvedDueDate: string | null;
  time: TimeHint | null;
  topics: string[];
}

export interface PreParseOptions {
  knownSubjects?: readonly KnownSubject[];
  /** Student's local date 'YYYY-MM-DD'. */
  today?: string;
}

export function preParse(text: string, options: PreParseOptions = {}): PreParseResult {
  const dateHints = extractDateHints(text);
  const preferred = dateHints.find((h) => h.role === "due") ?? dateHints[0];
  return {
    language: detectLanguage(text),
    taskType: detectTaskType(text),
    subject: detectSubject(text, options.knownSubjects ?? []),
    textbookReferences: extractTextbookReferences(text),
    dateHints,
    resolvedDueDate: preferred && options.today ? resolveDateHint(preferred, options.today) : null,
    time: extractTimeHint(text),
    topics: extractTopics(text),
  };
}

/** Compact, clearly-labelled hint block for prompts. Hints are advisory, never authoritative. */
export function formatPreParseHints(result: PreParseResult): string {
  const lines: string[] = ["Deterministic pre-parser hints (advisory; may be incomplete or wrong):"];
  lines.push(`- language: ${result.language}`);
  if (result.taskType) lines.push(`- taskType: ${result.taskType.taskType} (from "${result.taskType.matched}")`);
  if (result.subject) lines.push(`- subject: ${result.subject.name}${result.subject.subjectId ? ` [id ${result.subject.subjectId}]` : ""} (from "${result.subject.matched}")`);
  if (result.textbookReferences.length) lines.push(`- textbook: ${result.textbookReferences.map((r) => `${r.kind} ${r.numbers.join(",")} ("${r.raw}")`).join("; ")}`);
  if (result.dateHints.length) lines.push(`- date phrases: ${result.dateHints.map((h) => `"${h.raw}" (${h.kind}, role ${h.role})`).join("; ")}`);
  if (result.resolvedDueDate) lines.push(`- locally resolved date: ${result.resolvedDueDate}`);
  if (result.time) lines.push(`- time: ${result.time.time ?? `lesson #${result.time.lessonNumber}`} (from "${result.time.raw}")`);
  if (result.topics.length) lines.push(`- topics: ${result.topics.join("; ")}`);
  return lines.join("\n");
}
