/** Webhook idempotency ledger on `billing_events` (unique provider + provider_event_id). */
import type { Json, SylloClient } from "@syllo/database";

type Provider = "stripe" | "revenuecat";
export type LedgerStatus = "processed" | "failed" | "ignored";

/**
 * Records an incoming event. Returns `duplicate: true` when the same event was already
 * processed or ignored (repeated delivery). A previously failed / interrupted event is retried.
 */
/** How long a `received` ledger row counts as being processed by another delivery. */
export const LEDGER_IN_FLIGHT_MS = 2 * 60_000;

/**
 * Claims a webhook event in the idempotency ledger.
 * - `duplicate`: already processed/ignored → acknowledge without doing anything;
 * - `inProgress`: another delivery of the same event is being processed right now → answer 503
 *   so the provider retries later (prevents concurrent double processing);
 * - otherwise process it (a `failed` or stale `received` row is retried).
 */
export async function beginEvent(admin: SylloClient, input: { provider: Provider; eventId: string; type: string; payload: unknown; userId?: string | null }, now: Date = new Date()): Promise<{ duplicate: boolean; inProgress: boolean; id: string | null }> {
  const row = {
    provider: input.provider,
    provider_event_id: input.eventId.slice(0, 255),
    event_type: input.type.slice(0, 120),
    payload: input.payload as Json,
    status: "received" as const,
    ...(input.userId ? { user_id: input.userId } : {}),
  };
  const inserted = await admin.from("billing_events").upsert(row, { onConflict: "provider,provider_event_id", ignoreDuplicates: true }).select("id");
  if (inserted.error) throw new Error(`billing.ledger: ${inserted.error.message}`);
  if (inserted.data && inserted.data.length > 0) return { duplicate: false, inProgress: false, id: inserted.data[0]!.id };
  const existing = await admin.from("billing_events").select("id, status, received_at").eq("provider", input.provider).eq("provider_event_id", row.provider_event_id).maybeSingle();
  if (!existing.data) return { duplicate: false, inProgress: false, id: null };
  const done = existing.data.status === "processed" || existing.data.status === "ignored";
  const receivedAt = Date.parse(existing.data.received_at ?? "");
  const inProgress = !done && existing.data.status === "received" && Number.isFinite(receivedAt) && now.getTime() - receivedAt < LEDGER_IN_FLIGHT_MS;
  return { duplicate: done, inProgress, id: existing.data.id };
}

export async function finishEvent(admin: SylloClient, id: string | null, status: LedgerStatus, extra: { error?: string; userId?: string | null } = {}) {
  if (!id) return;
  await admin
    .from("billing_events")
    .update({ status, processed_at: new Date().toISOString(), error: extra.error?.slice(0, 500) ?? null, ...(extra.userId ? { user_id: extra.userId } : {}) })
    .eq("id", id);
}
