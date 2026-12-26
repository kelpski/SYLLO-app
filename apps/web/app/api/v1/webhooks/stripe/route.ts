import { ApiError } from "@syllo/api";
import { beginEvent, createStripeApi, finishEvent, handleStripeEvent, verifyStripeSignature, type StripeEvent } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";
import { billingConfig } from "@/lib/api/billing";
import { requireAdmin } from "@/lib/api/context";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";

/**
 * Stripe webhook. Signature verified on the raw body; deduplicated through billing_events; safe
 * against repeated and out-of-order deliveries. Errors return 5xx so Stripe retries.
 */
export const POST = createHandler({
  name: "webhooks.stripe",
  auth: "webhook",
  maxBodyBytes: 1024 * 1024,
  verifyWebhook: async (request, rawBody) => {
    const secret = billingConfig().stripe.webhookSecret;
    if (!secret) throw new ApiError("requires_configuration", "STRIPE_WEBHOOK_SECRET is not configured.");
    return verifyStripeSignature(rawBody, request.headers.get("stripe-signature"), secret);
  },
  handler: async ({ rawBody, logger }) => {
    const config = billingConfig();
    const admin = requireAdmin("Stripe webhooks");
    let event: StripeEvent;
    try {
      event = JSON.parse(rawBody) as StripeEvent;
    } catch {
      throw new ApiError("validation_failed", "Malformed event.");
    }
    if (!event?.id || !event.type || typeof event.created !== "number") throw new ApiError("validation_failed", "Malformed event.");
    const ledger = await beginEvent(admin, { provider: "stripe", eventId: event.id, type: event.type, payload: { type: event.type, created: event.created, object: event.data?.object?.id ?? null } });
    if (ledger.duplicate) return { received: true, duplicate: true };
    if (ledger.inProgress) throw new ApiError("unavailable", "This event is already being processed; it will be retried.", { details: { reason: "in_progress" } });
    try {
      const result = await handleStripeEvent({ admin, api: createStripeApi(config.stripe), graceDays: config.graceDays }, event);
      await finishEvent(admin, ledger.id, result.status, { userId: result.userId, ...(result.reason ? { error: result.reason } : {}) });
      return { received: true, status: result.status };
    } catch (error) {
      const message = errorMessage(error);
      logger.error("webhooks.stripe.failed", { eventType: event.type, error: message });
      await finishEvent(admin, ledger.id, "failed", { error: message });
      throw new ApiError("unavailable", "Event processing failed; it will be retried.");
    }
  },
});
