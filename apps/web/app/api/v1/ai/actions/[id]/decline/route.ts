import { ApiError, createActionExecutor } from "@syllo/api/server";
import { sha256Hex } from "@syllo/ai";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { requireAdmin } from "@/lib/api/context";

export const dynamic = "force-dynamic";

/** Declines a previewed AI action; nothing is changed and the token becomes unusable. */
export const POST = createHandler({
  name: "ai.actions.decline",
  auth: "user",
  schema: z.object({ token: z.string().min(20).max(200) }),
  rateLimit: { limit: 30, windowMs: 60_000 },
  handler: async ({ input, user, supabase, params }) => {
    const admin = requireAdmin("AI actions");
    const now = new Date();
    const { store, executor } = createActionExecutor({ db: supabase, admin, provider: null, now });
    const entry = await store.findByConfirmationTokenHash(await sha256Hex(input.token), user.id);
    if (!entry || entry.id !== params.id) throw new ApiError("not_found", "Action not found.");
    const declined = await executor.decline(input.token, { userId: user.id, locale: "lv", timezone: "Europe/Riga", now, turnOrigin: { trigger: "user" } });
    return { declined };
  },
});
