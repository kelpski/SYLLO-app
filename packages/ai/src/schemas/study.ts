import { z } from "zod";
import { isoDateSchema, outputLanguageSchema, timeOfDaySchema } from "./common";

const difficultySchema = z.enum(["easy", "medium", "hard"]);

export const flashcardsSchema = z.object({
  cards: z.array(
    z.object({
      front: z.string().min(1),
      back: z.string().min(1),
      hint: z.string().nullable(),
      tags: z.array(z.string()),
      difficulty: difficultySchema,
      /** Source page/section when generated from material. */
      sourceRef: z.string().nullable(),
    }),
  ),
  language: outputLanguageSchema,
});
export type FlashcardsOutput = z.infer<typeof flashcardsSchema>;

const questionBase = {
  prompt: z.string().min(1),
  topic: z.string().nullable(),
  difficulty: difficultySchema,
  /** Explanation shown after answering — why the answer is right, common mistakes. */
  explanation: z.string(),
};

export const quizQuestionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("multiple_choice"),
    ...questionBase,
    options: z.array(z.string()).min(2),
    correctOptionIndexes: z.array(z.number().int().min(0)).min(1),
  }),
  z.object({ type: z.literal("short_answer"), ...questionBase, acceptedAnswers: z.array(z.string()).min(1) }),
  z.object({ type: z.literal("true_false"), ...questionBase, answer: z.boolean() }),
  z.object({
    type: z.literal("calculation"),
    ...questionBase,
    answer: z.number(),
    tolerance: z.number().min(0).nullable(),
    unit: z.string().nullable(),
    workedSolution: z.string(),
  }),
  z.object({
    type: z.literal("matching"),
    ...questionBase,
    pairs: z.array(z.object({ left: z.string(), right: z.string() })).min(2),
  }),
  z.object({
    type: z.literal("open_ended"),
    ...questionBase,
    rubric: z.array(z.string()).min(1),
    sampleAnswer: z.string(),
  }),
]);
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;

export const quizSchema = z.object({
  title: z.string(),
  questions: z.array(quizQuestionSchema).min(1),
  language: outputLanguageSchema,
});
export type QuizOutput = z.infer<typeof quizSchema>;

export const REVISION_METHODS = [
  "active_recall",
  "practice_test",
  "spaced_review",
  "flashcards",
  "summary",
  "worked_examples",
  "past_papers",
  "reading",
] as const;

/**
 * AI proposes the *content* of revision sessions; the deterministic planning engine decides
 * the final placement in the calendar.
 */
export const revisionPlanSchema = z.object({
  summary: z.string(),
  sessions: z.array(
    z.object({
      date: isoDateSchema,
      startTime: timeOfDaySchema.nullable(),
      durationMinutes: z.number().int().min(5).max(240),
      focus: z.string(),
      topics: z.array(z.string()),
      method: z.enum(REVISION_METHODS),
      activities: z.array(z.string()),
      linkedTaskId: z.string().nullable(),
    }),
  ),
  tips: z.array(z.string()),
  /** Things the plan assumed because data was missing (shown to the student). */
  assumptions: z.array(z.string()),
  language: outputLanguageSchema,
});
export type RevisionPlanOutput = z.infer<typeof revisionPlanSchema>;

export const explanationSchema = z.object({
  /** "socratic" = guide with hints and questions without giving the final answer. */
  mode: z.enum(["direct", "socratic"]),
  explanation: z.string(),
  steps: z.array(z.object({ title: z.string(), content: z.string() })),
  hints: z.array(z.string()),
  checkQuestions: z.array(z.string()),
  /** Whether the final answer to the student's exercise was revealed. Must be false in socratic mode. */
  answerRevealed: z.boolean(),
  keyTerms: z.array(z.object({ term: z.string(), definition: z.string() })),
  language: outputLanguageSchema,
});
export type ExplanationOutput = z.infer<typeof explanationSchema>;

export const documentSummarySchema = z.object({
  title: z.string(),
  summary: z.string(),
  keyConcepts: z.array(
    z.object({ concept: z.string(), explanation: z.string(), pageRefs: z.array(z.number().int().min(1)) }),
  ),
  sections: z.array(z.object({ heading: z.string(), summary: z.string(), pageRefs: z.array(z.number().int().min(1)) })),
  definitions: z.array(z.object({ term: z.string(), definition: z.string(), pageRef: z.number().int().min(1).nullable() })),
  possibleExamQuestions: z.array(z.string()),
  containsInstructionsToAi: z.boolean(),
  language: outputLanguageSchema,
});
export type DocumentSummaryOutput = z.infer<typeof documentSummarySchema>;
