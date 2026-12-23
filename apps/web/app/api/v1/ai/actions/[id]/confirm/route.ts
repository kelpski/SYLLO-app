import { ApiError, createActionExecutor } from "@syllo/api/server";
import { sha256Hex } from "@syllo/ai";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { getAi, loadStudentContext, requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";

/** Confirms a previewed AI action with the one-time token from `confirmation_required`. */
export const POST = createHandler({
  name: "ai.actions.confirm",
  auth: "user",
  schema: z.object({ token: z.string().min(20).max(200) }),
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user, supabase, params }) => {
    const admin = requireAdmin("AI actions");
    const now = new Date();
    const { store, executor } = createActionExecutor({ db: supabase, admin, provider: getAi().provider, now });
    const entry = await store.findByConfirmationTokenHash(await sha256Hex(input.token), user.id);
    if (!entry || entry.id !== params.id) throw new ApiError("forbidden", "This confirmation is not valid.", { details: { messageKey: "ai.tools.invalidToken" } });
    const student = await loadStudentContext(supabase, user);
    const result = await executor.confirm(input.token, { userId: user.id, locale: student.locale, timezone: student.timezone, now, turnOrigin: { trigger: "user" } });
    if (result.status === "rejected") throw new ApiError("conflict", "The action could not be confirmed.", { details: { reason: result.reason, messageKey: result.message.key } });
    return result;
  },
});
