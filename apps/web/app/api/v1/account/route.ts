import { ApiError, deleteAccount } from "@syllo/api";
import { createStripeApi, loadBillingConfig } from "@syllo/api/server";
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
    // Stop web billing first: a deleted account must never keep being charged.
    const stripe = createStripeApi(loadBillingConfig(process.env).stripe);
    const admin = getSupabaseAdminClient();
    if (stripe && admin) {
      const { data: subs } = await admin.from("subscriptions").select("provider_subscription_id, status").eq("user_id", user.id).eq("provider", "stripe").in("status", ["active", "trialing", "past_due", "in_grace_period"]);
      for (const s of subs ?? []) {
        try {
          await stripe.cancelSubscription(s.provider_subscription_id);
        } catch (error) {
          logger.error("account.delete.stripe_cancel_failed", { error: error instanceof Error ? error.message : String(error) });
          throw new ApiError("unavailable", "Your subscription could not be cancelled, so the account was not deleted. Try again later.", { details: { messageKey: "billing.cancelBeforeDelete" } });
        }
      }
    }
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
