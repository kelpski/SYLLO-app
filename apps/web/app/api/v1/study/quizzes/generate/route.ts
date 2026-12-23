import { generateQuiz } from "@syllo/ai";
import { ApiError } from "@syllo/api";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { aiQuestionToRow, QUESTION_TYPES } from "@/lib/study/quiz";
import { ensureAssessmentForTask } from "@/lib/study/repo";
import { withAi } from "@/lib/study/server/ai";
import { loadDocumentMaterial, loadTaskMaterial, subjectName } from "@/lib/study/server/material";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const body = z.object({
  title: z.string().trim().max(200).optional(),
  subjectId: z.uuid().optional(),
  assessmentId: z.uuid().optional(),
  taskId: z.uuid().optional(),
  documentId: z.uuid().optional(),
  topics: z.array(z.string().trim().min(1).max(120)).max(15).default([]),
  questionCount: z.number().int().min(1).max(30).default(10),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]).default("mixed"),
  types: z.array(z.enum(QUESTION_TYPES)).min(1).max(6).default([...QUESTION_TYPES]),
  timeLimitMinutes: z.number().int().min(1).max(240).nullable().default(null),
  locale: z.enum(["en", "lv"]).optional(),
});

/** Generates a practice test with AI and saves it (quizzes.origin = 'ai'). */
export const POST = createHandler({
  name: "study.quizzes.generate",
  auth: "user",
  schema: body,
  rateLimit: { limit: 6, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    let material: string | null = null;
    let label = "study material";
    let subjectId = input.subjectId ?? null;
    let assessmentId = input.assessmentId ?? null;
    let title = input.title ?? null;
    const topics = [...input.topics];
    if (input.taskId) {
      const { task, material: text } = await loadTaskMaterial(supabase, input.taskId);
      material = text;
      label = "assignment";
      subjectId ??= task.subject_id;
      title ??= task.title;
      if (!assessmentId && ["test", "exam", "summative_assessment", "formative_assessment"].includes(task.task_type)) {
        const { data: full } = await supabase.from("tasks").select("*").eq("id", task.id).single();
        if (full) assessmentId = await ensureAssessmentForTask(supabase, full);
      }
    }
    if (assessmentId) {
      const { data: a } = await supabase.from("assessments").select("title, subject_id, topics, description").eq("id", assessmentId).maybeSingle();
      if (!a) throw new ApiError("not_found", "Assessment not found.");
      subjectId ??= a.subject_id;
      title ??= a.title;
      for (const t of a.topics) if (!topics.includes(t)) topics.push(t);
      if (!material && a.description) material = a.description;
    }
    if (input.documentId) {
      const m = await loadDocumentMaterial(supabase, input.documentId, 24_000);
      material = m.text;
      label = m.title;
      subjectId ??= m.subjectId;
      title ??= m.title;
    }
    if (!material && topics.length === 0) throw new ApiError("validation_failed", "Add at least one topic.", { details: { reason: "no_topics" } });
    const subject = await subjectName(supabase, subjectId);

    return withAi({ user, supabase }, { counter: "generation", kind: "quiz_generation", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const res = await generateQuiz(ai.provider, {
        now: ai.now,
        timezone: ai.timezone,
        locale: ai.locale,
        subjectName: subject,
        gradeLabel: ai.gradeLabel,
        topics,
        material,
        materialLabel: label,
        questionCount: input.questionCount,
        types: input.types,
        difficulty: input.difficulty,
      });
      if (res.data.questions.length === 0) throw new ApiError("unavailable", "The AI returned no usable questions.", { details: { messageKey: "ai.states.error" } });
      const { data: quiz, error } = await supabase
        .from("quizzes")
        .insert({
          title: (title ? title : res.data.title).slice(0, 200),
          description: topics.join(", ").slice(0, 1000) || null,
          subject_id: subjectId,
          assessment_id: assessmentId,
          document_id: input.documentId ?? null,
          origin: "ai",
          time_limit_seconds: input.timeLimitMinutes ? input.timeLimitMinutes * 60 : null,
        })
        .select("*")
        .single();
      if (error || !quiz) throw new ApiError("internal", "Could not save the practice test.");
      const rows = res.data.questions.map((q, i) => ({ ...aiQuestionToRow(q, i), quiz_id: quiz.id }));
      const saved = await supabase.from("quiz_questions").insert(rows).select("id");
      if (saved.error) {
        await supabase.from("quizzes").delete().eq("id", quiz.id);
        throw new ApiError("internal", "Could not save the questions.");
      }
      return { result: { quizId: quiz.id, questionCount: rows.length, aiGenerated: true, model: res.model }, usage: res.usage };
    });
  },
});
