import { deleteAccount } from "@syllo/api";
import { cleanUpBillingForDeletion, createStripeApi, loadBillingConfig, revokeGoogleConnections, type BillingDeletionResult } from "@syllo/api/server";
import { GoogleCalendarProvider, loadEncryptionKeys, loadGoogleCalendarConfig } from "@syllo/integrations";
import { deleteAccountSchema } from "@syllo/auth";
import { createHandler } from "@/lib/api/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createEphemeralAnonClient } from "@/lib/supabase/token";
import { ignoreFailure } from "@/lib/ignore-failure";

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
    const admin = getSupabaseAdminClient();
    const cleanup: { billing: BillingDeletionResult | null } = { billing: null };
    const result = await deleteAccount({
      user,
      input,
      adminClient: admin,
      createAnonClient: createEphemeralAnonClient,
      logger,
      // Only after the re-authentication check inside deleteAccount (a wrong password must not
      // cancel anything): cancel Stripe + delete the customer, delete the RevenueCat subscriber,
      // then end Werloo's Google Calendar access.
      beforeDelete: async () => {
        if (admin) {
          const config = loadBillingConfig(process.env);
          cleanup.billing = await cleanUpBillingForDeletion({ admin, stripe: createStripeApi(config.stripe), revenueCatSecretApiKey: config.revenueCatSecretApiKey, logger }, user.id);
        }
        const keys = admin ? await loadEncryptionKeys(process.env) : null;
        if (admin && keys) {
          const google = new GoogleCalendarProvider(loadGoogleCalendarConfig(process.env));
          if (google.availability().availability === "available") {
            const r = await revokeGoogleConnections(admin, keys, user.id, google);
            if (r.failed) logger.warn("account.delete.google_revoke_failed", { failed: r.failed });
          }
        }
      },
    });
    // The account is already gone; clearing the local session cookie is a courtesy.
    if (via === "cookie") await ignoreFailure(supabase.auth.signOut({ scope: "local" }), "local sign-out after account deletion");
    // The store subscription cannot be cancelled by us: the client shows "cancel it in the App Store / Google Play".
    return { ...result, storeSubscription: cleanup.billing?.storeSubscription ?? { active: false, stores: [], renewsAt: null }, revenueCat: cleanup.billing?.revenueCat ?? "requires_configuration" };
  },
});
