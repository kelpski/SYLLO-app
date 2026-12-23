import { ApiError } from "@syllo/api";
import type { TablesUpdate } from "@syllo/database";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";

export const dynamic = "force-dynamic";

const body = z
  .object({
    sessionId: z.uuid().nullable().default(null),
    taskId: z.uuid().nullable().default(null),
    subjectId: z.uuid().nullable().default(null),
    title: z.string().trim().max(200).nullable().default(null),
    startedAt: z.iso.datetime({ offset: true }),
    endedAt: z.iso.datetime({ offset: true }),
    /** Focused minutes measured by the timer (breaks excluded). */
    focusedMinutes: z.number().int().min(0).max(1440),
    plannedMinutes: z.number().int().min(1).max(1440).nullable().default(null),
    taskCompleted: z.boolean().default(false),
    progressPercent: z.number().int().min(0).max(100).nullable().default(null),
    estimate: z.enum(["accurate", "longer", "shorter"]).nullable().default(null),
    /** When the task is not finished: the student's own estimate of the minutes left. */
    remainingMinutes: z.number().int().min(0).max(10080).nullable().default(null),
    notes: z.string().max(5000).nullable().default(null),
  })
  .refine((b) => Date.parse(b.endedAt) >= Date.parse(b.startedAt), { message: "endedAt must be after startedAt", path: ["endedAt"] });

/**
 * Ends a focus session: records the actual duration in study_sessions.actual_minutes and adds it
 * to tasks.actual_minutes, and applies the student's end-of-session answers.
 */
export const POST = createHandler({
  name: "focus.complete",
  auth: "user",
  schema: body,
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, supabase }) => {
    let task: { id: string; actual_minutes: number | null; progress_percent: number; subject_id: string | null; status: string } | null = null;
    if (input.taskId) {
      const { data } = await supabase.from("tasks").select("id, actual_minutes, progress_percent, subject_id, status").eq("id", input.taskId).is("deleted_at", null).maybeSingle();
      if (!data) throw new ApiError("not_found", "Task not found.");
      task = data;
    }
    const startedAt = new Date(input.startedAt);
    const endedAt = new Date(Math.max(Date.parse(input.endedAt), startedAt.getTime() + 60_000));
    const progressDelta = task && input.progressPercent !== null ? input.progressPercent - task.progress_percent : null;
    const sessionPatch = {
      status: "completed" as const,
      actual_minutes: input.focusedMinutes,
      started_at: startedAt.toISOString(),
      completed_at: endedAt.toISOString(),
      ends_at: endedAt.toISOString(),
      notes: input.notes,
      ...(progressDelta !== null ? { progress_delta: Math.max(-100, Math.min(100, progressDelta)) } : {}),
    };
    let sessionId = input.sessionId;
    if (sessionId) {
      const { error } = await supabase.from("study_sessions").update(sessionPatch).eq("id", sessionId);
      if (error) sessionId = null;
    }
    if (!sessionId) {
      const { data, error } = await supabase
        .from("study_sessions")
        .insert({
          ...sessionPatch,
          task_id: task?.id ?? null,
          subject_id: input.subjectId ?? task?.subject_id ?? null,
          title: input.title,
          starts_at: startedAt.toISOString(),
          planned_minutes: Math.max(1, input.plannedMinutes ?? input.focusedMinutes),
          is_flexible: false,
        })
        .select("id")
        .single();
      if (error || !data) throw new ApiError("internal", "Could not save the session.");
      sessionId = data.id;
    }

    let taskResult: { actualMinutes: number; status: string } | null = null;
    if (task) {
      const actual = (task.actual_minutes ?? 0) + input.focusedMinutes;
      const patch: TablesUpdate<"tasks"> = { actual_minutes: actual };
      if (input.taskCompleted) patch.status = "completed";
      else {
        if (input.progressPercent !== null) patch.progress_percent = input.progressPercent;
        if (task.status === "todo" && input.focusedMinutes > 0) patch.status = "in_progress";
        if (input.remainingMinutes !== null) patch.estimated_minutes = actual + input.remainingMinutes;
      }
      const { data, error } = await supabase.from("tasks").update(patch).eq("id", task.id).select("actual_minutes, status").single();
      if (error || !data) throw new ApiError("internal", "Could not update the task.");
      taskResult = { actualMinutes: data.actual_minutes ?? actual, status: data.status };
    }
    return { sessionId, task: taskResult };
  },
});
