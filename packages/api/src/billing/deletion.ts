/**
 * Billing clean-up when a student deletes their account. Runs after re-authentication and before
 * any data is deleted (deleteAccount's `beforeDelete`):
 *
 * 1. Stripe: cancel live subscriptions, then delete the customer (removes the email, name and
 *    payment methods held at Stripe) and the `billing_customers` row. Failures abort the deletion
 *    so nobody is charged for an account that no longer exists.
 * 2. RevenueCat: delete the subscriber (REST API, `REVENUECAT_SECRET_API_KEY`). Without the key,
 *    `requires_configuration` is logged and deletion continues; a failed call is logged too.
 * 3. Report whether an App Store / Google Play subscription will keep renewing: deleting the
 *    account cannot cancel it (only the student can, in the store), so the client must warn.
 */
import type { SylloClient } from "@syllo/database";
import { ApiError } from "../errors";
import type { Logger } from "../logging";
import type { StripeApi } from "./stripe";

export const REVENUECAT_API_BASE = "https://api.revenuecat.com";

export type StoreName = "app_store" | "play_store" | "other";

export interface StoreSubscriptionNotice {
  /** True when a store subscription is active and set to renew: the student must cancel it in the store. */
  active: boolean;
  stores: StoreName[];
  /** Latest period end among those subscriptions (ISO), when known. */
  renewsAt: string | null;
}

export interface BillingDeletionResult {
  stripe: { subscriptionsCancelled: number; customersDeleted: number };
  revenueCat: "deleted" | "not_found" | "requires_configuration" | "failed";
  storeSubscription: StoreSubscriptionNotice;
}

const LIVE = ["active", "trialing", "past_due", "in_grace_period"] as const;

function storeOf(metadata: unknown): StoreName {
  const s = String((metadata as { store?: unknown } | null)?.store ?? "").toUpperCase();
  if (s === "APP_STORE" || s === "MAC_APP_STORE") return "app_store";
  if (s === "PLAY_STORE") return "play_store";
  return "other";
}

/** DELETE /v1/subscribers/{app_user_id}. 404 means RevenueCat never saw this user. */
export async function deleteRevenueCatSubscriber(appUserId: string, secretKey: string, fetchFn: typeof fetch = fetch, base = REVENUECAT_API_BASE): Promise<"deleted" | "not_found"> {
  const res = await fetchFn(`${base}/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${secretKey}`, accept: "application/json" },
  });
  if (res.status === 404) return "not_found";
  if (!res.ok) throw new Error(`revenuecat delete subscriber: ${res.status}`);
  return "deleted";
}

export async function cleanUpBillingForDeletion(
  deps: { admin: SylloClient; stripe: StripeApi | null; revenueCatSecretApiKey: string | null; fetch?: typeof fetch; logger?: Logger },
  userId: string,
): Promise<BillingDeletionResult> {
  const { admin, stripe, logger } = deps;

  // 3 first: the rows disappear with the account.
  const { data: subs } = await admin
    .from("subscriptions")
    .select("provider, provider_subscription_id, status, cancel_at_period_end, current_period_end, metadata")
    .eq("user_id", userId)
    .in("status", [...LIVE]);
  const renewingStore = (subs ?? []).filter((s) => s.provider === "revenuecat" && !s.cancel_at_period_end);
  const storeSubscription: StoreSubscriptionNotice = {
    active: renewingStore.length > 0,
    stores: [...new Set(renewingStore.map((s) => storeOf(s.metadata)))],
    renewsAt: renewingStore.map((s) => s.current_period_end).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null,
  };

  // 1. Stripe.
  let subscriptionsCancelled = 0;
  let customersDeleted = 0;
  if (stripe) {
    try {
      for (const s of (subs ?? []).filter((x) => x.provider === "stripe")) {
        await stripe.cancelSubscription(s.provider_subscription_id);
        subscriptionsCancelled++;
      }
      const { data: customers } = await admin.from("billing_customers").select("provider_customer_id").eq("user_id", userId).eq("provider", "stripe");
      for (const c of customers ?? []) {
        try {
          await stripe.deleteCustomer(c.provider_customer_id);
        } catch (error) {
          // Already deleted at Stripe: nothing left to remove.
          if (!/\b404\b/.test(error instanceof Error ? error.message : String(error))) throw error;
        }
        customersDeleted++;
      }
      if (customers?.length) await admin.from("billing_customers").delete().eq("user_id", userId).eq("provider", "stripe");
    } catch (error) {
      logger?.error("account.delete.stripe_cleanup_failed", { error: error instanceof Error ? error.message : String(error) });
      throw new ApiError("unavailable", "Your subscription could not be cancelled, so the account was not deleted. Try again later.", { details: { messageKey: "billing.cancelBeforeDelete" } });
    }
  }

  // 2. RevenueCat.
  let revenueCat: BillingDeletionResult["revenueCat"];
  if (!deps.revenueCatSecretApiKey) {
    revenueCat = "requires_configuration";
    logger?.warn("account.delete.revenuecat_requires_configuration", { reason: "REVENUECAT_SECRET_API_KEY not set; subscriber record kept at RevenueCat" });
  } else {
    try {
      revenueCat = await deleteRevenueCatSubscriber(userId, deps.revenueCatSecretApiKey, deps.fetch);
    } catch (error) {
      revenueCat = "failed";
      logger?.error("account.delete.revenuecat_failed", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { stripe: { subscriptionsCancelled, customersDeleted }, revenueCat, storeSubscription };
}
