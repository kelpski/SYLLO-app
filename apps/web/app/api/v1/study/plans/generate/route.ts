import { requireEntitlement } from "@syllo/api/server";
import { generateRevisionPlan } from "@syllo/ai";
import { ApiError } from "@syllo/api";
import { addDaysLocal, todayIn } from "@syllo/utils";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { withAi } from "@/lib/study/server/ai";
import { subjectName } from "@/lib/study/server/material";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const body = z
  .object({
  assessmentId: z.uuid().optional(),
  /** A test that exists only as a task (study_plans.task_id). */
  taskId: z.uuid().optional(),
  topics: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  /** Minutes the student can study per day (their own input; optional). */
  dailyMinutes: z.number().int().min(10).max(300).optional(),
  locale: z.enum(["en", "lv"]).optional(),
  })
  .refine((b) => Boolean(b.assessmentId || b.taskId), { message: "Give an assessment or a task." });

/**
 * AI revision plan for an assessment, saved as a draft study plan + version (nothing is put in
 * the calendar here: sessions are scheduled only after the student confirms the preview).
 */
export const POST = createHandler({
  name: "study.plans.generate",
  auth: "user",
  schema: body,
  rateLimit: { limit: 6, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    await requireEntitlement({ user, supabase }, "exam_prep.personalised");
    let a: { assessmentId: string | null; taskId: string | null; title: string; subject_id: string | null; scheduled_on: string | null; description: string | null; topics: string[] };
    if (input.assessmentId) {
      const { data } = await supabase.from("assessments").select("*").eq("id", input.assessmentId).maybeSingle();
      if (!data) throw new ApiError("not_found", "Assessment not found.");
      a = { assessmentId: data.id, taskId: input.taskId ?? null, title: data.title, subject_id: data.subject_id, scheduled_on: data.scheduled_on, description: data.description, topics: data.topics };
    } else {
      const { data } = await supabase.from("tasks").select("id, title, subject_id, due_date, description, assessment_id").eq("id", input.taskId!).is("deleted_at", null).maybeSingle();
      if (!data) throw new ApiError("not_found", "Task not found.");
      a = { assessmentId: data.assessment_id, taskId: data.id, title: data.title, subject_id: data.subject_id, scheduled_on: data.due_date, description: data.description, topics: [] };
    }
    const topics = input.topics?.length ? input.topics : a.topics;
    const subject = await subjectName(supabase, a.subject_id);
    return withAi({ user, supabase }, { counter: "generation", kind: "study_plan", ...(input.locale ? { locale: input.locale } : {}) }, async (ai) => {
      const today = todayIn(ai.timezone, ai.now);
      const slots: { date: string; minutes: number }[] = [];
      if (input.dailyMinutes && a.scheduled_on) {
        for (let d = addDaysLocal(today, 1); d < a.scheduled_on && slots.length < 30; d = addDaysLocal(d, 1)) slots.push({ date: d, minutes: input.dailyMinutes });
      }
      const res = await generateRevisionPlan(ai.provider, {
        now: ai.now,
        timezone: ai.timezone,
        locale: ai.locale,
        subjectName: subject,
        gradeLabel: ai.gradeLabel,
        topics: [a.title, ...topics],
        material: a.description,
        materialLabel: "assessment description",
        assessmentDate: a.scheduled_on,
        availableSlots: slots,
      });
      const sessions = res.data.sessions.filter((s) => s.date > today).sort((x, y) => (x.date < y.date ? -1 : 1));
      const proposal = { ...res.data, sessions };

      const { data: existing } = await supabase.from("study_plans").select("id").eq(a.assessmentId ? "assessment_id" : "task_id", (a.assessmentId ?? a.taskId)!).neq("status", "archived").order("created_at", { ascending: false }).limit(1).maybeSingle();
      let planId = existing?.id ?? null;
      if (!planId) {
        const { data: plan, error } = await supabase
          .from("study_plans")
          .insert({
            assessment_id: a.assessmentId,
            task_id: a.taskId,
            subject_id: a.subject_id,
            title: a.title.slice(0, 200),
            status: "draft",
            starts_on: sessions[0]?.date ?? null,
            ends_on: sessions.at(-1)?.date ?? null,
            settings: { origin: "ai" },
          })
          .select("id")
          .single();
        if (error || !plan) throw new ApiError("internal", "Could not save the plan.");
        planId = plan.id;
      } else {
        await supabase.from("study_plans").update({ starts_on: sessions[0]?.date ?? null, ends_on: sessions.at(-1)?.date ?? null }).eq("id", planId);
        await supabase.from("study_plan_versions").update({ superseded_at: new Date().toISOString() }).eq("plan_id", planId).is("superseded_at", null);
      }
      const { data: last } = await supabase.from("study_plan_versions").select("version_number").eq("plan_id", planId).order("version_number", { ascending: false }).limit(1).maybeSingle();
      const { data: version, error: vErr } = await supabase
        .from("study_plan_versions")
        .insert({
          plan_id: planId,
          version_number: (last?.version_number ?? 0) + 1,
          generated_by: "ai",
          engine_version: res.model,
          input_snapshot: { assessmentId: a.assessmentId, taskId: a.taskId, topics, assessmentDate: a.scheduled_on, dailyMinutes: input.dailyMinutes ?? null },
          proposal,
        })
        .select("*")
        .single();
      if (vErr || !version) throw new ApiError("internal", "Could not save the plan version.");
      return { result: { planId, version, aiGenerated: true }, usage: res.usage };
    });
  },
});
