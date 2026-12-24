import { explainConcept, generateSubtasks } from "@syllo/ai";
import { ApiError, enforceUsage, getEntitlements, recordUsage } from "@syllo/api/server";
import { estimateDuration, type DurationSample } from "@syllo/planning-engine";
import type { TaskType } from "@syllo/types";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { loadStudentContext, requireAdmin, requireAi } from "@/lib/api/context";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * AI help on one assignment. `explain` and `breakDown` return a preview the task page shows in
 * place (break-down steps are only saved when the student adds them). `estimate` needs no AI:
 * it personalises the default duration with the student's own completed-task history.
 */
export const POST = createHandler({
  name: "tasks.ai",
  auth: "user",
  schema: z.object({ action: z.enum(["explain", "breakDown", "estimate"]), question: z.string().trim().max(1000).optional(), socratic: z.boolean().optional() }),
  rateLimit: { limit: 20, windowMs: 60_000 },
  handler: async ({ input, user, supabase, params, request }) => {
    const { data: task } = await supabase.from("tasks").select("id, title, task_type, subject_id, difficulty, estimated_minutes, original_instructions, description").eq("id", String(params.id)).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
    if (!task) throw new ApiError("not_found", "Task not found.");

    if (input.action === "estimate") {
      // Personalised estimates (from the student's own history) are Pro; Free gets the typical time.
      const personalised = (await getEntitlements(supabase, user.id)).keys.includes("durations.personalised");
      if (!personalised) {
        const estimate = estimateDuration({ type: task.task_type as TaskType, difficulty: task.difficulty, subjectId: task.subject_id, baseMinutes: task.estimated_minutes }, []);
        return { action: "estimate", estimate, usedAi: false, personalised: false };
      }
      const { data: done } = await supabase.from("tasks").select("subject_id, task_type, estimated_minutes, actual_minutes, completed_at").eq("user_id", user.id).eq("status", "completed").not("actual_minutes", "is", null).not("estimated_minutes", "is", null).order("completed_at", { ascending: false }).limit(200);
      const history: DurationSample[] = (done ?? []).map((d) => ({ subjectId: d.subject_id, type: d.task_type as TaskType, estimatedMinutes: d.estimated_minutes!, actualMinutes: d.actual_minutes!, ...(d.completed_at ? { completedAt: new Date(d.completed_at) } : {}) }));
      const estimate = estimateDuration({ type: task.task_type as TaskType, difficulty: task.difficulty, subjectId: task.subject_id, baseMinutes: task.estimated_minutes }, history);
      return { action: "estimate", estimate, usedAi: false, personalised: true };
    }

    const { config, provider } = requireAi();
    const admin = requireAdmin("AI help");
    const student = await loadStudentContext(supabase, user);
    const now = new Date();
    // Explaining and breaking down an assignment is assistant help (message quota), not a study generation.
    await enforceUsage(admin, user.id, student.plan, "message", config, now, student.timezone);
    const subject = task.subject_id ? (await supabase.from("subjects").select("name").eq("id", task.subject_id).eq("user_id", user.id).maybeSingle()).data?.name ?? null : null;
    const base = { now, timezone: student.timezone, locale: student.locale, subjectName: subject, signal: request.signal };
    const material = [task.original_instructions, task.description].filter(Boolean).join("\n\n") || null;

    if (input.action === "explain") {
      const res = await explainConcept(provider, { ...base, question: input.question || task.title, socratic: input.socratic ?? false, material });
      await recordUsage(admin, user.id, "chat_message", now, student.timezone, res.usage ?? {});
      return { action: "explain", explanation: res.data, usedAi: true };
    }
    const res = await generateSubtasks(provider, { ...base, taskTitle: task.title, instructions: material, maxSubtasks: 8 });
    await recordUsage(admin, user.id, "chat_message", now, student.timezone, res.usage ?? {});
    return { action: "breakDown", subtasks: res.data.subtasks, rationale: res.data.rationale, usedAi: true };
  },
});
