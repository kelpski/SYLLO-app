import { z } from "zod";
import {
  aiTaskTypeSchema,
  confidenceSchema,
  isoDateSchema,
  outputLanguageSchema,
  textbookReferenceSchema,
  timeOfDaySchema,
} from "./common";

export const PARSED_TASK_FIELDS = ["title", "subject", "taskType", "dueDate", "dueTime", "estimatedMinutes"] as const;
export const parsedTaskFieldSchema = z.enum(PARSED_TASK_FIELDS);
export type ParsedTaskField = z.infer<typeof parsedTaskFieldSchema>;

/** Natural-language task creation ("Piektdien PD latviešu valodā par darbības vārdiem."). */
export const parsedTaskSchema = z.object({
  title: z.string().min(1),
  /** Subject as the student would recognise it; prefer a name from the supplied subject list. */
  subjectName: z.string().nullable(),
  /** id from the supplied subject list when it clearly matches, else null. */
  subjectId: z.string().nullable(),
  taskType: aiTaskTypeSchema,
  /** The date phrase exactly as written ("piektdien", "by Friday"). */
  dueDateText: z.string().nullable(),
  /** Resolved calendar date in the student's time zone, or null when unknown/ambiguous. */
  dueDate: isoDateSchema.nullable(),
  dueTime: timeOfDaySchema.nullable(),
  estimatedMinutes: z.number().int().min(1).max(1440).nullable(),
  topics: z.array(z.string()),
  /** e.g. "87. lpp., 5. un 6. uzdevums". */
  textbookReferences: z.array(textbookReferenceSchema),
  notes: z.string().nullable(),
  confidence: z.object({
    title: confidenceSchema,
    subject: confidenceSchema,
    taskType: confidenceSchema,
    dueDate: confidenceSchema,
    dueTime: confidenceSchema,
    estimatedMinutes: confidenceSchema,
  }),
  missingFields: z.array(parsedTaskFieldSchema),
  needsClarification: z.boolean(),
  /** One short question in the student's language when something essential is ambiguous. */
  clarificationQuestion: z.string().nullable(),
  language: outputLanguageSchema,
});
export type ParsedTask = z.infer<typeof parsedTaskSchema>;

export const subtasksSchema = z.object({
  subtasks: z.array(
    z.object({
      title: z.string().min(1),
      estimatedMinutes: z.number().int().min(1).max(600).nullable(),
      order: z.number().int().min(0),
    }),
  ),
  rationale: z.string().nullable(),
});
export type SubtasksOutput = z.infer<typeof subtasksSchema>;
