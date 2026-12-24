/** Billing provider configuration from env. Missing values mean `requires_configuration`. */
type Env = Readonly<Record<string, string | undefined>>;
const str = (env: Env, k: string) => env[k]?.trim() || null;

export interface StripeConfig {
  secretKey: string | null;
  webhookSecret: string | null;
  priceMonthly: string | null;
  priceYearly: string | null;
  apiBase: string;
}

export interface BillingConfig {
  stripe: StripeConfig;
  revenueCatWebhookAuth: string | null;
  /** RevenueCat secret REST API key (`sk_…`): deletes the subscriber when an account is deleted. */
  revenueCatSecretApiKey: string | null;
  /** Oldest RevenueCat webhook event accepted, in hours (replay window). */
  revenueCatEventMaxAgeHours: number;
  /** Days of continued access after a failed renewal payment. */
  graceDays: number;
}

export function loadBillingConfig(env: Env): BillingConfig {
  const grace = Number(env.BILLING_GRACE_DAYS);
  return {
    stripe: {
      secretKey: str(env, "STRIPE_SECRET_KEY"),
      webhookSecret: str(env, "STRIPE_WEBHOOK_SECRET"),
      priceMonthly: str(env, "STRIPE_PRICE_PRO_MONTHLY"),
      priceYearly: str(env, "STRIPE_PRICE_PRO_YEARLY"),
      apiBase: str(env, "STRIPE_API_BASE") ?? "https://api.stripe.com",
    },
    revenueCatWebhookAuth: str(env, "REVENUECAT_WEBHOOK_AUTH"),
    revenueCatSecretApiKey: str(env, "REVENUECAT_SECRET_API_KEY"),
    revenueCatEventMaxAgeHours: (() => {
      const h = Number(env.REVENUECAT_EVENT_MAX_AGE_HOURS);
      return env.REVENUECAT_EVENT_MAX_AGE_HOURS?.trim() && Number.isFinite(h) && h > 0 ? Math.min(24 * 30, h) : 72;
    })(),
    graceDays: Number.isFinite(grace) && grace >= 0 && env.BILLING_GRACE_DAYS?.trim() ? Math.min(30, grace) : 7,
  };
}

export const stripeCheckoutConfigured = (c: StripeConfig) => Boolean(c.secretKey && c.priceMonthly && c.priceYearly);
