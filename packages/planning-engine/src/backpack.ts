/**
 * Smart backpack: a checklist for a school day from (a) that day's lessons, (b) instructions of
 * tasks due that day / for those lessons, and (c) the student's recurring items.
 *
 * - Keyword lexicon (LV + EN, matched on lower-cased, diacritic-stripped text by word prefix):
 *   kalkulators/calculator, sporta forma/sports clothes, darba burtnīca/workbook, mācību
 *   grāmata/textbook, izdrukāta lapa/printed worksheet, dators/laptop, mākslas piederumi/art
 *   supplies, lineāls/ruler, cirkulis/compass, austiņas/headphones, atlants/atlas,
 *   vārdnīca/dictionary, peldkostīms/swimwear, zibatmiņa/USB drive, parakstīta
 *   veidlapa/signed form, nauda/money, maiņas apavi/indoor shoes.
 * - Per-subject defaults by subject name: Sports → sports clothes + sports shoes;
 *   Matemātika/Fizika/Ķīmija → calculator; Vizuālā māksla → art supplies; Datorika → headphones.
 * - Every lesson also yields a `subjectMaterials` item (notebook/textbook for that subject).
 * Item keys are i18n message keys `backpack.item.<name>`; custom recurring items keep the
 * student's own label.
 */
import { type LocalDate, foldForComparison, weekdayOf } from "@syllo/utils";
import { type Message, msg } from "./types";

export type BackpackItemName =
  | "calculator"
  | "sportsClothes"
  | "sportsShoes"
  | "workbook"
  | "textbook"
  | "printedWorksheet"
  | "laptop"
  | "artSupplies"
  | "ruler"
  | "compass"
  | "headphones"
  | "atlas"
  | "dictionary"
  | "swimwear"
  | "usbDrive"
  | "signedForm"
  | "money"
  | "indoorShoes";

/** [item, phrases] — phrases are folded (no diacritics); each word matches by prefix. */
export const BACKPACK_LEXICON: ReadonlyArray<[BackpackItemName, readonly string[]]> = [
  ["calculator", ["kalkulator", "calculator", "skaitlotaj"]],
  ["sportsClothes", ["sporta form", "sporta terp", "sports cloth", "sportswear", "pe kit", "gym cloth"]],
  ["sportsShoes", ["sporta apav", "sporta kurp", "sneaker", "trainers", "sports shoe"]],
  ["workbook", ["darba burtnic", "darba lap", "workbook"]],
  ["textbook", ["macibu gramat", "gramat", "textbook", "course book"]],
  ["printedWorksheet", ["izdrukat", "izdruk", "printed", "print out", "printout", "worksheet"]],
  ["laptop", ["dator", "portativ", "laptop", "planset", "tablet"]],
  ["artSupplies", ["makslas piederum", "otas", "kras", "akvarel", "guas", "art suppl", "paints", "brushes"]],
  ["ruler", ["lineal", "ruler"]],
  ["compass", ["cirkul", "compass"]],
  ["headphones", ["austin", "headphone", "earphone"]],
  ["atlas", ["atlant", "atlas", "kontu"]],
  ["dictionary", ["vardnic", "dictionary"]],
  ["swimwear", ["peldkostim", "peldbikse", "peldcepur", "swimsuit", "swimwear", "swimming"]],
  ["usbDrive", ["zibatmin", "usb", "flash drive"]],
  ["signedForm", ["parakstit", "atlauj", "veidlap", "permission slip", "signed form", "consent form"]],
  ["money", ["nauda", "naudu", "money", "eiro", "euro"]],
  ["indoorShoes", ["mainas apav", "maina apavi", "indoor shoe"]],
];

/** Subject-name stems (folded) → default items. */
export const SUBJECT_DEFAULTS: ReadonlyArray<[readonly string[], readonly BackpackItemName[]]> = [
  [["sport", "fiziska audzinasana", "physical education", "pe"], ["sportsClothes", "sportsShoes"]],
  [["matematik", "math", "algebra", "geometrij", "geometry"], ["calculator"]],
  [["fizik", "physics"], ["calculator"]],
  [["kimij", "chemistry"], ["calculator"]],
  [["vizuala maksl", "maksla", "art", "zimesan"], ["artSupplies"]],
  [["datorik", "informatik", "programmesan", "computer", "computing"], ["headphones"]],
];

export interface BackpackLesson {
  subjectId: string;
  subjectName?: string | null;
  /** Lesson date (used to filter recurring items by weekday). */
  date?: LocalDate | string;
}

export interface BackpackTask {
  id: string;
  subjectId: string | null;
  text: string;
}

export interface RecurringBackpackItem {
  /** A lexicon item name, or omit and use `label` for a custom item. */
  item?: BackpackItemName;
  label?: string;
  /** ISO weekdays; omit = every school day. */
  weekdays?: number[];
  /** Only when this subject has a lesson. */
  subjectId?: string | null;
}

export interface BackpackInput {
  date: LocalDate | string;
  lessons: readonly BackpackLesson[];
  tasks?: readonly BackpackTask[];
  recurring?: readonly RecurringBackpackItem[];
  includeSubjectMaterials?: boolean;
}

export interface BackpackEntry {
  /** i18n key (`backpack.item.calculator`) or `backpack.item.custom` for custom labels. */
  item: Message;
  label: string | null;
  reasons: Message[];
  subjectIds: string[];
  taskIds: string[];
}

function matchesPhrase(folded: string, phrase: string): boolean {
  const words = folded.split(/[^a-z0-9]+/).filter(Boolean);
  const parts = phrase.split(" ");
  for (let i = 0; i + parts.length <= words.length; i++) {
    // words match by prefix; very short stems (≤ 3 letters, e.g. "pe", "usb") must match exactly
    if (parts.every((p, k) => (p.length <= 3 ? words[i + k] === p : words[i + k]!.startsWith(p)))) return true;
  }
  return false;
}

export function detectItemsInText(text: string): BackpackItemName[] {
  const folded = foldForComparison(text);
  const out: BackpackItemName[] = [];
  for (const [item, phrases] of BACKPACK_LEXICON) {
    if (phrases.some((p) => matchesPhrase(folded, p))) out.push(item);
  }
  return out;
}

export function subjectDefaultItems(subjectName: string): BackpackItemName[] {
  const folded = foldForComparison(subjectName);
  const out = new Set<BackpackItemName>();
  for (const [stems, items] of SUBJECT_DEFAULTS) {
    if (stems.some((s) => matchesPhrase(folded, s))) items.forEach((i) => out.add(i));
  }
  return [...out];
}

export function buildBackpack(input: BackpackInput): BackpackEntry[] {
  const weekday = weekdayOf(input.date);
  const entries = new Map<string, BackpackEntry>();
  const add = (key: string, item: Message, label: string | null, reason: Message, subjectId?: string | null, taskId?: string) => {
    const e = entries.get(key) ?? { item, label, reasons: [], subjectIds: [], taskIds: [] };
    if (!e.reasons.some((r) => r.key === reason.key && JSON.stringify(r.params) === JSON.stringify(reason.params))) e.reasons.push(reason);
    if (subjectId && !e.subjectIds.includes(subjectId)) e.subjectIds.push(subjectId);
    if (taskId && !e.taskIds.includes(taskId)) e.taskIds.push(taskId);
    entries.set(key, e);
  };
  const lessonSubjects = new Set(input.lessons.map((l) => l.subjectId));

  for (const lesson of input.lessons) {
    for (const item of lesson.subjectName ? subjectDefaultItems(lesson.subjectName) : []) {
      add(item, msg(`backpack.item.${item}`), null, msg("backpack.reason.lesson", { subjectId: lesson.subjectId }), lesson.subjectId);
    }
    if (input.includeSubjectMaterials ?? true) {
      add(
        `materials:${lesson.subjectId}`,
        msg("backpack.item.subjectMaterials", { subjectId: lesson.subjectId }),
        null,
        msg("backpack.reason.lesson", { subjectId: lesson.subjectId }),
        lesson.subjectId,
      );
    }
  }
  for (const task of input.tasks ?? []) {
    for (const item of detectItemsInText(task.text)) {
      add(item, msg(`backpack.item.${item}`), null, msg("backpack.reason.task", { taskId: task.id }), task.subjectId, task.id);
    }
  }
  for (const r of input.recurring ?? []) {
    if (r.weekdays && !r.weekdays.includes(weekday)) continue;
    if (r.subjectId && !lessonSubjects.has(r.subjectId)) continue;
    if (r.item) {
      add(r.item, msg(`backpack.item.${r.item}`), null, msg("backpack.reason.recurring"), r.subjectId ?? null);
    } else if (r.label) {
      add(`custom:${foldForComparison(r.label)}`, msg("backpack.item.custom", { label: r.label }), r.label, msg("backpack.reason.recurring"), r.subjectId ?? null);
    }
  }
  const order = (k: string) => (k.startsWith("materials:") ? 2 : k.startsWith("custom:") ? 1 : 0);
  return [...entries.entries()]
    .sort(([a], [b]) => order(a) - order(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([, e]) => ({ ...e, subjectIds: e.subjectIds.sort(), taskIds: e.taskIds.sort() }));
}
