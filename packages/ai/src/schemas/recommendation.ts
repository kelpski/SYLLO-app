import { z } from "zod";

export const RECOMMENDATION_KINDS = [
  "start_task",
  "study_session",
  "review_flashcards",
  "prepare_assessment",
  "break_down_task",
  "reschedule",
  "catch_up",
  "rest",
] as const;

export const recommendationSchema = z.object({
  recommendations: z.array(
    z.object({
      kind: z.enum(RECOMMENDATION_KINDS),
      title: z.string(),
      /** Must reference concrete data from context ("PD in 2 days, 0 of 3 sessions done"). */
      reason: z.string(),
      relatedTaskIds: z.array(z.string()),
      urgency: z.enum(["low", "medium", "high"]),
      estimatedMinutes: z.number().int().min(1).max(600).nullable(),
    }),
  ),
});
export type RecommendationOutput = z.infer<typeof recommendationSchema>;
