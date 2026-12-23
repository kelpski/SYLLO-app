import { ApiError } from "@syllo/api";
import { createHandler } from "@/lib/api/server";
import { requireStripe } from "@/lib/api/billing";
import { getSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Stripe Billing Portal (cancel, update card, switch monthly/yearly). App-store purchases are managed in the store. */
export const POST = createHandler({
  name: "billing.portal",
  auth: "user",
  input: "none",
  rateLimit: { limit: 10, windowMs: 60_000 },
  handler: async ({ user, supabase }) => {
    const stripe = requireStripe();
    const { data } = await supabase.from("billing_customers").select("provider_customer_id").eq("user_id", user.id).eq("provider", "stripe").maybeSingle();
    if (!data) throw new ApiError("not_found", "No web subscription to manage.", { details: { messageKey: "billing.noWebSubscription" } });
    const session = await stripe.createPortalSession({ customer: data.provider_customer_id, returnUrl: `${getSiteUrl()}/settings?section=subscription` });
    return { url: session.url };
  },
});
