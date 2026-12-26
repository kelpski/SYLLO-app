import { ApiError } from "@syllo/api";
import { beginEvent, finishEvent, handleRevenueCatEvent, revenueCatEventInWindow, verifyRevenueCatAuth, type RevenueCatEvent } from "@syllo/api/server";
import { createHandler } from "@/lib/api/server";
import { billingConfig } from "@/lib/api/billing";
import { requireAdmin } from "@/lib/api/context";
import { errorMessage } from "@syllo/utils";

export const dynamic = "force-dynamic";

/** RevenueCat webhook (App Store / Google Play). `Authorization` must equal REVENUECAT_WEBHOOK_AUTH. */
export const POST = createHandler({
  name: "webhooks.revenuecat",
  auth: "webhook",
  maxBodyBytes: 512 * 1024,
  verifyWebhook: async (request) => {
    const expected = billingConfig().revenueCatWebhookAuth;
    if (!expected) throw new ApiError("requires_configuration", "REVENUECAT_WEBHOOK_AUTH is not configured.");
    return verifyRevenueCatAuth(request.headers.get("authorization"), expected);
  },
  handler: async ({ rawBody, logger }) => {
    const config = billingConfig();
    const admin = requireAdmin("RevenueCat webhooks");
    let event: RevenueCatEvent;
    try {
      event = (JSON.parse(rawBody) as { event: RevenueCatEvent }).event;
    } catch {
      throw new ApiError("validation_failed", "Malformed event.");
    }
    if (!event?.id || !event.type || typeof event.event_timestamp_ms !== "number") throw new ApiError("validation_failed", "Malformed event.");
    // Replay protection: only recent events (REVENUECAT_EVENT_MAX_AGE_HOURS, default 72) are
    // processed; repeats inside the window are deduplicated by event id below. Old events are
    // acknowledged (2xx, so RevenueCat stops retrying) but never applied.
    if (!revenueCatEventInWindow(event.event_timestamp_ms, Date.now(), config.revenueCatEventMaxAgeHours)) {
      logger.warn("webhooks.revenuecat.outside_window", { eventType: event.type });
      return { received: true, status: "ignored", reason: "outside_window" };
    }
    const ledger = await beginEvent(admin, { provider: "revenuecat", eventId: event.id, type: event.type, payload: { type: event.type, product_id: event.product_id ?? null, store: event.store ?? null, environment: event.environment ?? null, at: event.event_timestamp_ms } });
    if (ledger.duplicate) return { received: true, duplicate: true };
    if (ledger.inProgress) throw new ApiError("unavailable", "This event is already being processed; it will be retried.", { details: { reason: "in_progress" } });
    try {
      const result = await handleRevenueCatEvent({ admin, graceDays: config.graceDays }, event);
      await finishEvent(admin, ledger.id, result.status, { userId: result.userId, ...(result.reason ? { error: result.reason } : {}) });
      return { received: true, status: result.status };
    } catch (error) {
      const message = errorMessage(error);
      logger.error("webhooks.revenuecat.failed", { eventType: event.type, error: message });
      await finishEvent(admin, ledger.id, "failed", { error: message });
      throw new ApiError("unavailable", "Event processing failed; it will be retried.");
    }
  },
});
