import { ApiError, createActionExecutor } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";
import { getAi, loadStudentContext, requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";

/** Undoes an executed AI action within its undo window. */
export const POST = createHandler({
  name: "ai.actions.undo",
  auth: "user",
  input: "none",
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ user, supabase, params }) => {
    const admin = requireAdmin("AI actions");
    const now = new Date();
    const { executor } = createActionExecutor({ db: supabase, admin, provider: getAi().provider, now });
    const student = await loadStudentContext(supabase, user);
    const result = await executor.undo(String(params.id), { userId: user.id, locale: student.locale, timezone: student.timezone, now, turnOrigin: { trigger: "user" } });
    if (!result.ok) throw new ApiError("conflict", "This action cannot be undone.", { details: { reason: result.reason, messageKey: result.message.key } });
    return result;
  },
});
