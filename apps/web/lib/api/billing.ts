import "server-only";

import { createStripeApi, loadBillingConfig, planLimits, type BillingConfig, type StripeApi } from "@syllo/api/server";
import { ApiError } from "@syllo/api";

export function billingConfig(): BillingConfig {
  return loadBillingConfig(process.env);
}

export const limits = () => planLimits(process.env);

/** Stripe API client, or `requires_configuration` when STRIPE_SECRET_KEY is missing. */
export function requireStripe(config = billingConfig()): StripeApi {
  const api = createStripeApi(config.stripe);
  if (!api) throw new ApiError("requires_configuration", "Web payments are not configured (STRIPE_SECRET_KEY).", { details: { reason: "stripe_not_configured", messageKey: "billing.states.notConfigured" } });
  return api;
}
