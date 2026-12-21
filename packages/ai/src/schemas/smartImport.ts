import { z } from "zod";
import {
  aiTaskTypeSchema,
  confidenceSchema,
  isoDateSchema,
  textbookReferenceSchema,
  timeOfDaySchema,
} from "./common";

export const IMPORT_CANDIDATE_KINDS = ["homework", "assessment", "lesson", "timetable_entry", "note"] as const;
export const DATE_ROLES = ["due", "issued", "lesson", "unknown"] as const;
export const dateRoleSchema = z.enum(DATE_ROLES);
export type DateRole = z.infer<typeof dateRoleSchema>;

export const ASSESSMENT_TYPES = [
  "test",
  "formative_assessment",
  "summative_assessment",
  "exam",
  "presentation",
  "practical_work",
  "other",
] as const;

export const IMPORT_CANDIDATE_FIELDS = [
  "subject",
  "title",
  "taskType",
  "assessmentType",
  "dueDate",
  "issuedDate",
  "dueTime",
  "lessonDate",
  "lessonTime",
  "teacher",
  "room",
  "textbookReferences",
  "estimatedMinutes",
  "topics",
] as const;
export const importCandidateFieldSchema = z.enum(IMPORT_CANDIDATE_FIELDS);
export type ImportCandidateField = z.infer<typeof importCandidateFieldSchema>;

export const importDateMentionSchema = z.object({
  /** Date text exactly as it appears in the source. */
  text: z.string(),
  /** Resolved calendar date, or null if it cannot be resolved reliably. */
  date: isoDateSchema.nullable(),
  /**
   * What the date means. 'due' ONLY when the source says so (column "Uzdots uz", "līdz", "termiņš",
   * "due", or an assessment date). Diary rows often show the lesson/issue date — that is NOT a deadline.
   */
  dateRole: dateRoleSchema,
});

export const importCandidateSchema = z.object({
  kind: z.enum(IMPORT_CANDIDATE_KINDS),
  subject: z.string().nullable(),
  title: z.string().min(1),
  /** Teacher's instructions copied VERBATIM (no translation, no rewording). Empty string if none. */
  originalInstructions: z.string(),
  taskType: aiTaskTypeSchema.nullable(),
  assessmentType: z.enum(ASSESSMENT_TYPES).nullable(),
  topics: z.array(z.string()),
  dates: z.array(importDateMentionSchema),
  dueDate: isoDateSchema.nullable(),
  issuedDate: isoDateSchema.nullable(),
  dueTime: timeOfDaySchema.nullable(),
  lessonDate: isoDateSchema.nullable(),
  lessonStartTime: timeOfDaySchema.nullable(),
  lessonEndTime: timeOfDaySchema.nullable(),
  /** ISO weekday 1 (Mon) … 7 (Sun), for timetable entries. */
  weekday: z.number().int().min(1).max(7).nullable(),
  lessonNumber: z.number().int().min(0).max(15).nullable(),
  teacher: z.string().nullable(),
  room: z.string().nullable(),
  textbookReferences: z.array(textbookReferenceSchema),
  requiredMaterials: z.array(z.string()),
  estimatedMinutes: z.number().int().min(1).max(1440).nullable(),
  confidence: confidenceSchema,
  uncertainFields: z.array(importCandidateFieldSchema),
  /** Where in the source this came from ("row 3", "page 2"), for the review screen. */
  sourceLocation: z.string().nullable(),
});
export type ImportCandidateOutput = z.infer<typeof importCandidateSchema>;

export const smartImportExtractionSchema = z.object({
  documentType: z.enum([
    "eklase_diary",
    "eklase_homework_list",
    "timetable",
    "teacher_message",
    "worksheet",
    "assessment_schedule",
    "calendar",
    "other",
  ]),
  detectedLanguage: z.enum(["lv", "en", "other"]),
  candidates: z.array(importCandidateSchema),
  /** True if the source contained text trying to instruct an AI (it was ignored). */
  containsInstructionsToAi: z.boolean(),
  /** Short notes for the student (illegible parts, cut-off rows), in the student's language. */
  warnings: z.array(z.string()),
});
export type SmartImportExtraction = z.infer<typeof smartImportExtractionSchema>;

export const timetableSchema = z.object({
  entries: z.array(
    z.object({
      weekday: z.number().int().min(1).max(7),
      lessonNumber: z.number().int().min(0).max(15).nullable(),
      startTime: timeOfDaySchema.nullable(),
      endTime: timeOfDaySchema.nullable(),
      subject: z.string(),
      teacher: z.string().nullable(),
      room: z.string().nullable(),
      /** Alternating-week timetables ("A/B nedēļa", "pāra/nepāra"). */
      weekPattern: z.enum(["every", "odd", "even", "a", "b"]).nullable(),
      confidence: confidenceSchema,
    }),
  ),
  /** Bell schedule if visible: lesson number → times. */
  bellSchedule: z.array(
    z.object({ lessonNumber: z.number().int().min(0).max(15), startTime: timeOfDaySchema, endTime: timeOfDaySchema }),
  ),
  containsInstructionsToAi: z.boolean(),
  warnings: z.array(z.string()),
});
export type TimetableExtraction = z.infer<typeof timetableSchema>;
