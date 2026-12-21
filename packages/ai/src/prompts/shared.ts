import type { Locale } from "@syllo/types";
import { describeNow, type InstantLike } from "../time";

export interface PromptTimeContext {
  /** The current instant (server clock). */
  now: InstantLike;
  /** Student's IANA time zone, e.g. "Europe/Riga". */
  timezone: string;
  /** Student's UI locale; the model must answer in this language. */
  locale: Locale;
}

export const LOCALE_NAMES: Record<Locale, string> = { lv: "Latvian (latviešu valoda)", en: "English" };

export function timeContextBlock(ctx: PromptTimeContext): string {
  return [
    `Current local date and time: ${describeNow(ctx.now, ctx.timezone)}.`,
    `Resolve every relative date ("rīt", "piektdien", "next week", "uz pirmdienu") against this local date in ${ctx.timezone}. Weeks start on Monday.`,
  ].join("\n");
}

export function languageRule(locale: Locale): string {
  return `Write all human-readable text in ${LOCALE_NAMES[locale]} unless the student clearly writes in another language. Keep subject names, teacher instructions and quotations in their original language.`;
}

export interface PromptSubject {
  id: string;
  name: string;
}

export function subjectListBlock(subjects: readonly PromptSubject[]): string {
  if (subjects.length === 0) return "The student has not added any subjects yet.";
  return [
    "The student's subjects (id: name). Match to these when clearly the same subject; never invent ids:",
    ...subjects.slice(0, 40).map((s) => `- ${s.id}: ${s.name.replace(/[\r\n]/g, " ").slice(0, 80)}`),
  ].join("\n");
}

export const LATVIAN_SCHOOL_GLOSSARY = [
  "Latvian school terminology you must understand:",
  "- PD / pārbaudes darbs / kontroldarbs = test; FD / formatīvais (vērtēšanas) darbs = formative assessment; ieskaite / summatīvais / nobeiguma darbs = summative assessment; eksāmens, CE (centralizētais eksāmens), valsts pārbaudes darbs = exam.",
  "- ZPD (zinātniski pētnieciskais darbs) / projekta darbs = research project; grupu projekts = group project; laboratorijas / praktiskais darbs = practical work; prezentācija = presentation.",
  "- MD / mājasdarbs = homework; mājas lasīšana = assigned reading; atkārtošana = revision; domraksts / eseja / referāts = written assignment.",
  "- \"87. lpp.\" = page 87; \"5. un 6. uzdevums\" = exercises 5 and 6; \"5.-7. vingr.\" = exercises 5 to 7; \"3. stundā\" = in the 3rd lesson.",
  "- \"Uz pirmdienu\" / \"līdz piektdienai\" = due by Monday / Friday. In E-klase diaries the row date is usually the lesson date; homework listed there is due at the NEXT lesson unless a date says otherwise (\"Uzdots uz\" = due on).",
  "- Latvian grades use a 1–10 scale; 'ieskaitīts/neieskaitīts' = pass/fail.",
].join("\n");
