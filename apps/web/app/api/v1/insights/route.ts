import { requireEntitlement } from "@syllo/api/server";
import { generateInsights, type HistorySession, type HistoryTask } from "@syllo/planning-engine";
import type { TaskType } from "@syllo/types";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { gradeKind, toEntries } from "@/lib/study/grades";
import { convertGrade } from "@syllo/planning-engine";

export const dynamic = "force-dynamic";

const query = z.object({ windowDays: z.coerce.number().int().min(7).max(120).default(28) });

/**
 * Learning-pattern insights from the student's own history. The engine only returns an insight
 * when there is enough data (sample sizes are included so the UI can say "based on 6 tasks").
 */
export const GET = createHandler({
  name: "insights.list",
  auth: "user",
  schema: query,
  rateLimit: { limit: 60, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    // Learning-pattern insights are advanced analytics (Pro); basic stats stay free.
    await requireEntitlement({ user, supabase }, "analytics.advanced");
    const now = new Date();
    const since = new Date(now.getTime() - input.windowDays * 86_400_000).toISOString();
    const [profile, tasks, sessions, grades] = await Promise.all([
      supabase.from("profiles").select("timezone").eq("user_id", user.id).maybeSingle(),
      supabase.from("tasks").select("id, subject_id, task_type, estimated_minutes, actual_minutes, completed_at").is("deleted_at", null).gte("completed_at", since).limit(2000),
      supabase.from("study_sessions").select("id, task_id, starts_at, ends_at, status").is("deleted_at", null).gte("starts_at", since).limit(5000),
      supabase.from("grades").select("*").eq("is_predicted", false).gte("graded_on", since.slice(0, 10)).limit(2000),
    ]);
    const historyTasks: HistoryTask[] = (tasks.data ?? []).map((t) => ({
      id: t.id,
      subjectId: t.subject_id,
      type: t.task_type as TaskType,
      estimatedMinutes: t.estimated_minutes,
      actualMinutes: t.actual_minutes,
      completedAt: t.completed_at ? new Date(t.completed_at) : null,
    }));
    const historySessions: HistorySession[] = (sessions.data ?? []).map((s) => ({ id: s.id, taskId: s.task_id, start: new Date(s.starts_at), end: new Date(s.ends_at), status: s.status }));
    const gradeRows = (grades.data ?? []).filter((g) => gradeKind(g.category) === "summative");
    const assessments = toEntries(gradeRows).map((e) => {
      const row = gradeRows.find((g) => g.id === e.id)!;
      return { subjectId: row.subject_id, grade: convertGrade(e.value, e.scale, "lv_10"), date: new Date(`${row.graded_on}T12:00:00Z`) };
    });
    const insights = generateInsights({ now, timezone: profile.data?.timezone || "Europe/Riga", tasks: historyTasks, sessions: historySessions, assessments, windowDays: input.windowDays });
    return { insights, windowDays: input.windowDays, sampleSizes: { tasks: historyTasks.length, sessions: historySessions.length, grades: assessments.length } };
  },
});
