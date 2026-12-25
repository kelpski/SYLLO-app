import { ApiError } from "@syllo/api";
import { getEntitlements, stripeCheckoutConfigured } from "@syllo/api/server";
import { z } from "zod";
import { createHandler } from "@/lib/api/server";
import { billingConfig, requireStripe } from "@/lib/api/billing";
import { loadStudentContext, requireAdmin } from "@/lib/api/context";
import { getSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Starts Stripe Checkout for Werloo Premium. The subscription only becomes real via the webhook. */
export const POST = createHandler({
  name: "billing.checkout",
  auth: "user",
  schema: z.object({ period: z.enum(["monthly", "yearly"]) }),
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ input, user, supabase }) => {
    const config = billingConfig();
    if (!stripeCheckoutConfigured(config.stripe)) {
      throw new ApiError("requires_configuration", "Web payments are not configured.", { details: { reason: "stripe_not_configured", messageKey: "billing.states.notConfigured" } });
    }
    const stripe = requireStripe(config);
    const admin = requireAdmin("Payments");
    const current = await getEntitlements(supabase, user.id);
    if (current.plan === "pro") throw new ApiError("conflict", "You already have Werloo Premium.", { details: { messageKey: "billing.alreadyPro" } });

    let customer = (await admin.from("billing_customers").select("provider_customer_id").eq("user_id", user.id).eq("provider", "stripe").maybeSingle()).data?.provider_customer_id ?? null;
    if (!customer) {
      customer = (await stripe.createCustomer({ email: user.email, userId: user.id })).id;
      const { error } = await admin.from("billing_customers").upsert({ user_id: user.id, provider: "stripe", provider_customer_id: customer }, { onConflict: "user_id,provider" });
      if (error) throw new ApiError("internal", "Could not save the customer.");
    }
    const student = await loadStudentContext(supabase, user);
    const base = `${getSiteUrl()}/settings?section=subscription`;
    const session = await stripe.createCheckoutSession({
      customer,
      userId: user.id,
      price: (input.period === "monthly" ? config.stripe.priceMonthly : config.stripe.priceYearly)!,
      successUrl: `${base}&checkout=success`,
      cancelUrl: `${base}&checkout=cancelled`,
      locale: student.locale,
    });
    return { url: session.url };
  },
});
