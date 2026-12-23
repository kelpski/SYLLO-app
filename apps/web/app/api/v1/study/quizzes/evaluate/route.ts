import { requireEntitlement } from "@syllo/api/server";
import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { parseCorrect } from "@/lib/study/quiz";
import { withAi } from "@/lib/study/server/ai";
import { evaluateOpenAnswer } from "@/lib/study/server/qa";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z.object({
  questionId: z.uuid(),
  answer: z.string().trim().min(1).max(6000),
  locale: z.enum(["en", "lv"]).optional(),
});

/** AI evaluation of an open-ended answer against the question's rubric (labelled as AI in the UI). */
export const POST = createHandler({
  name: "study.quizzes.evaluate",
  auth: "user",
  schema: body,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    await requireEntitlement({ user, supabase }, "practice_tests");
    const { data: q } = await supabase.from("quiz_questions").select("id, question_type, prompt, correct_answer").eq("id", input.questionId).maybeSingle();
    if (!q) throw new ApiError("not_found", "Question not found.");
    if (q.question_type !== "open") throw new ApiError("validation_failed", "Only open-ended answers are evaluated by AI.");
    const correct = parseCorrect("open", q.correct_answer);
    if (correct.kind !== "open") throw new ApiError("validation_failed", "Invalid question.");
    return withAi({ user, supabase }, { counter: "generation", kind: "quiz_generation", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const { result, usage } = await evaluateOpenAnswer(ai.provider, {
        prompt: q.prompt,
        rubric: correct.rubric,
        sampleAnswer: correct.sampleAnswer,
        answer: input.answer,
        locale: ai.locale,
      });
      return { result: { ...result, aiGenerated: true }, usage };
    });
  },
});
