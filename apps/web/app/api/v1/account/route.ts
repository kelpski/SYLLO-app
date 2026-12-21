import { deleteAccount } from "@syllo/api";
import { deleteAccountSchema } from "@syllo/auth";
import { createHandler } from "@/lib/api/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createEphemeralAnonClient } from "@/lib/supabase/token";

export const dynamic = "force-dynamic";

/**
 * Permanently deletes the caller's account.
 * Body: { "confirmation": "DELETE", "password"?: string }
 * Requires sign-in within the last 10 minutes, or the current password.
 */
export const DELETE = createHandler({
  name: "account.delete",
  auth: "user",
  schema: deleteAccountSchema,
  input: "json",
  rateLimit: { limit: 5, windowMs: 15 * 60_000 },
  handler: async ({ user, input, supabase, via, logger }) => {
    const result = await deleteAccount({
      user,
      input,
      adminClient: getSupabaseAdminClient(),
      createAnonClient: createEphemeralAnonClient,
      logger,
    });
    if (via === "cookie") await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return result;
  },
});
