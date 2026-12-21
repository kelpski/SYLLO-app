/**
 * Natural-language task creation. AI parse when configured, deterministic lexicon fallback
 * otherwise. The result is a DRAFT the student confirms; nothing is saved here.
 */
import { ASSESSMENT_TASK_TYPES, type Locale } from "@syllo/types";
import { preParse, type KnownSubject, type PreParseResult } from "./latvian";
import { buildTaskParseSystemPrompt } from "./prompts/parsing";
import type { AiProvider, TokenUsage } from "./provider";
import { redactPii, wrapUntrusted } from "./safety";
import { parsedTaskSchema, type ParsedTask, type ParsedTaskField } from "./schemas/task";
import { isValidIsoDate } from "./smartImport";
import { localDate, toDate, type InstantLike } from "./time";

export interface ParseTaskInput {
  /** null/undefined → deterministic lexicon only (AI not configured). */
  provider?: AiProvider | null;
  text: string;
  now: InstantLike;
  timezone: string;
  locale: Locale;
  subjects: readonly KnownSubject[];
  signal?: AbortSignal;
}

export interface ParseTaskResult {
  task: ParsedTask;
  source: "ai" | "lexicon";
  hints: PreParseResult;
  usage: TokenUsage | null;
}

const clamp = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export async function parseTaskFromText(input: ParseTaskInput): Promise<ParseTaskResult> {
  const now = toDate(input.now);
  const today = localDate(now, input.timezone);
  const text = redactPii(input.text.trim()).text.slice(0, 2_000);
  const hints = preParse(text, { knownSubjects: input.subjects, today });

  if (!input.provider) {
    return { task: lexiconTask(text, hints, input.locale), source: "lexicon", hints, usage: null };
  }

  const res = await input.provider.generateStructured(parsedTaskSchema, {
    name: "parsed_task",
    system: buildTaskParseSystemPrompt({ now, timezone: input.timezone, locale: input.locale, subjects: input.subjects, hints }),
    // The student's own message — still fenced so embedded pasted text cannot steer the parser.
    user: wrapUntrusted(text, "student message"),
    maxOutputTokens: 1_500,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  return { task: normaliseParsedTask(res.data, input.subjects, hints), source: "ai", hints, usage: res.usage };
}

/** Enforces invariants on model output (exported for tests). */
export function normaliseParsedTask(task: ParsedTask, subjects: readonly KnownSubject[], hints: PreParseResult): ParsedTask {
  const subject = task.subjectId ? subjects.find((s) => s.id === task.subjectId) : undefined;
  const subjectId = subject ? subject.id : null;
  let dueDate = isValidIsoDate(task.dueDate) ? task.dueDate : null;
  // If the model copied a date phrase but could not resolve it, use the deterministic resolver
  // only when that phrase is the one the lexicon resolved.
  if (!dueDate && task.dueDateText && hints.resolvedDueDate) {
    const phrase = task.dueDateText.trim().toLowerCase();
    if (hints.dateHints.some((h) => h.raw.toLowerCase() === phrase || phrase.includes(h.raw.toLowerCase()))) dueDate = hints.resolvedDueDate;
  }
  const confidence = {
    title: clamp(task.confidence.title),
    subject: subject || task.subjectName ? clamp(task.confidence.subject) : 0,
    taskType: clamp(task.confidence.taskType),
    dueDate: dueDate ? clamp(task.confidence.dueDate) : 0,
    dueTime: task.dueTime ? clamp(task.confidence.dueTime) : 0,
    estimatedMinutes: task.estimatedMinutes ? clamp(task.confidence.estimatedMinutes) : 0,
  };
  const missing = new Set<ParsedTaskField>(task.missingFields);
  if (!dueDate) missing.add("dueDate");
  else missing.delete("dueDate");
  if (!subject && !task.subjectName) missing.add("subject");
  if (!task.dueTime) missing.add("dueTime");
  if (!task.estimatedMinutes) missing.add("estimatedMinutes");
  const isAssessment = (ASSESSMENT_TASK_TYPES as readonly string[]).includes(task.taskType);
  const needsClarification = task.needsClarification || (isAssessment && !dueDate);
  return {
    ...task,
    title: task.title.trim().slice(0, 200),
    subjectId,
    subjectName: subject ? subject.name : task.subjectName,
    dueDate,
    confidence,
    missingFields: [...missing],
    needsClarification,
    clarificationQuestion: needsClarification ? task.clarificationQuestion : null,
  };
}

function lexiconTask(text: string, hints: PreParseResult, locale: Locale): ParsedTask {
  const taskType = hints.taskType?.taskType ?? "homework";
  const subjectName = hints.subject?.name ?? null;
  const topic = hints.topics[0] ?? null;
  // A deterministic title from the student's own words (no invented content).
  const title = (topic ? `${hints.taskType?.matched ?? ""} ${topic}`.trim() : text).replace(/[.!?]+$/u, "").slice(0, 120);
  const due = hints.dateHints.find((h) => h.role === "due") ?? hints.dateHints[0];
  const missing: ParsedTaskField[] = [];
  if (!hints.resolvedDueDate) missing.push("dueDate");
  if (!subjectName) missing.push("subject");
  if (!hints.time?.time) missing.push("dueTime");
  missing.push("estimatedMinutes");
  return {
    title: title || text.slice(0, 120),
    subjectName,
    subjectId: hints.subject?.subjectId ?? null,
    taskType,
    dueDateText: due?.raw ?? null,
    dueDate: hints.resolvedDueDate,
    dueTime: hints.time?.time ?? null,
    estimatedMinutes: null,
    topics: hints.topics,
    textbookReferences: hints.textbookReferences,
    notes: hints.time?.lessonNumber != null ? `#${hints.time.lessonNumber}` : null,
    confidence: {
      title: 0.4,
      subject: hints.subject?.confidence ?? 0,
      taskType: hints.taskType?.confidence ?? 0.3,
      dueDate: hints.resolvedDueDate ? 0.7 : 0,
      dueTime: hints.time?.time ? 0.7 : 0,
      estimatedMinutes: 0,
    },
    missingFields: missing,
    needsClarification: !hints.resolvedDueDate && (ASSESSMENT_TASK_TYPES as readonly string[]).includes(taskType),
    clarificationQuestion: null,
    language: hints.language === "en" ? "en" : hints.language === "lv" ? "lv" : locale,
  };
}
