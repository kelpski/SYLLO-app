/**
 * Natural-language quick add. Online: `POST /api/v1/tasks/parse` (`{ draft, usedAi }`).
 * Offline or when the server is unavailable: a deterministic on-device parser using the shared
 * `@syllo/utils` date/duration resolvers (Latvian + English). Either way the student reviews the
 * draft before anything is saved.
 */
import type { TaskType } from "@syllo/types";
import { parseDurationText, resolveFirstDate } from "@syllo/utils";


export interface TaskDraft {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  estimatedMinutes: number | null;
  subjectId: string | null;
  taskType: TaskType;
  /** Where the draft came from (shown to the student). */
  origin: "ai" | "server" | "device" | "manual";
}

const TYPE_KEYWORDS: Array<[RegExp, TaskType]> = [
  [/\b(eksām\w*|exam\w*)/i, "exam"],
  [/\b(kontroldarb\w*|ieskait\w*|test\w*|quiz\w*)/i, "test"],
  [/\b(referāt\w*|prezentācij\w*|presentation\w*|uzstāšan\w*)/i, "presentation"],
  [/\b(projekt\w*|project\w*|pētījum\w*|research)/i, "research_project"],
  [/\b(lasīt\w*|izlasīt\w*|read\w*)/i, "reading"],
  [/\b(atkārto\w*|revise|revision|review)/i, "revision"],
  [/\b(laboratorij\w*|praktisk\w*|practical|lab)\b/i, "practical_work"],
];

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function parseLocally(
  text: string,
  ctx: { now: Date; timeZone: string; subjects: ReadonlyArray<{ id: string; name: string; short_name?: string | null }> },
): TaskDraft {
  let title = text.trim();
  const date = resolveFirstDate(title, { now: ctx.now, timezone: ctx.timeZone, weekStart: 1 });
  const duration = parseDurationText(title);
  const strip = (part: string | undefined) => {
    if (!part) return;
    title = title.replace(part, " ");
  };
  strip(date?.matchedText);
  strip(duration?.matchedText);
  const folded = fold(text);
  const subject = [...ctx.subjects]
    .sort((a, b) => b.name.length - a.name.length)
    .find((s) => {
      const names = [s.name, s.short_name].filter(Boolean).map((n) => fold(n!));
      return names.some((n) => n.length >= 3 && (folded.includes(n) || folded.includes(n.slice(0, Math.max(4, n.length - 2)))));
    });
  const type = TYPE_KEYWORDS.find(([re]) => re.test(text))?.[1] ?? "homework";
  title = title
    .replace(/\s+(līdz|uz|for|by|until|due)\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.:;–-]+|[\s,.:;–-]+$/g, "")
    .trim();
  return {
    title: title || text.trim(),
    dueDate: date?.date ?? null,
    dueTime: null,
    estimatedMinutes: duration?.minutes ?? null,
    subjectId: subject?.id ?? null,
    taskType: type,
    origin: "device",
  };
}

