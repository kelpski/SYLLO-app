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
    graceDays: Number.isFinite(grace) && grace >= 0 && env.BILLING_GRACE_DAYS?.trim() ? Math.min(30, grace) : 7,
  };
}

export const stripeCheckoutConfigured = (c: StripeConfig) => Boolean(c.secretKey && c.priceMonthly && c.priceYearly);
