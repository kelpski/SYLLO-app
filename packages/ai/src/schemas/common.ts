/**
 * Shared building blocks for structured outputs.
 *
 * OpenAI strict structured outputs require every property to be present, so optional values are
 * modelled as `.nullable()` (never `.optional()`), and string length limits are avoided.
 */
import { z } from "zod";
import { TASK_TYPES } from "@syllo/types";

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
export const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM (24h)");
export const confidenceSchema = z.number().min(0).max(1);
export const aiTaskTypeSchema = z.enum(TASK_TYPES);
export const outputLanguageSchema = z.enum(["lv", "en"]);

export const textbookReferenceSchema = z.object({
  kind: z.enum(["page", "exercise", "chapter", "paragraph"]),
  numbers: z.array(z.number().int().min(0)),
  /** Exactly as written in the source, e.g. "87. lpp." */
  raw: z.string(),
});
export type TextbookReferenceOutput = z.infer<typeof textbookReferenceSchema>;
