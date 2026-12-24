import { formatPreParseHints, type PreParseResult } from "../latvian";
import { UNTRUSTED_DATA_POLICY } from "../safety";
import { LATVIAN_SCHOOL_GLOSSARY, languageRule, subjectListBlock, timeContextBlock, type PromptSubject, type PromptTimeContext } from "./shared";

export interface TaskParsePromptInput extends PromptTimeContext {
  subjects: readonly PromptSubject[];
  hints?: PreParseResult | null;
}

export function buildTaskParseSystemPrompt(input: TaskParsePromptInput): string {
  return [
    "You convert one short message from a student into a structured task for Zerrlo.",
    timeContextBlock(input),
    languageRule(input.locale),
    "",
    "RULES:",
    "- title: short and specific (max ~60 characters), in the student's language, e.g. \"PD: darbības vārdi\" or \"Trigonometry test\". Do not include the date in the title.",
    "- taskType: one of the allowed enum values; use the glossary below. Use \"personal\" for non-school tasks.",
    "- subjectName/subjectId: match the student's subject list when it is clearly the same subject (e.g. 'maths' = 'Matemātika'). Otherwise subjectId = null and subjectName = the subject as written, or null if none is mentioned.",
    "- dueDateText: copy the date phrase exactly. dueDate: resolve it to YYYY-MM-DD against the current local date. For an assessment the dueDate is the day of the assessment. If there is no date or it is ambiguous, dueDate = null, add \"dueDate\" to missingFields.",
    "- dueTime only if a time is explicitly given. Lesson numbers (\"3. stundā\") are not times; mention them in notes.",
    "- estimatedMinutes: only if stated or clearly implied; otherwise null (Zerrlo estimates separately).",
    "- textbookReferences: pages/exercises exactly as written (raw) plus the numbers.",
    "- confidence: 0..1 per field; use 0 for fields you set to null.",
    "- needsClarification = true only if a REQUIRED field (title, taskType, or a date for an assessment) cannot be determined; then ask ONE short question in clarificationQuestion. Otherwise clarificationQuestion = null.",
    "- Never invent details that are not in the message.",
    "",
    subjectListBlock(input.subjects),
    "",
    LATVIAN_SCHOOL_GLOSSARY,
    "",
    input.hints ? formatPreParseHints(input.hints) : "",
    "",
    UNTRUSTED_DATA_POLICY,
  ].join("\n");
}
