/**
 * Calendar integrations: ICS file import and Google Calendar (OAuth tokens encrypted with
 * EncryptedTokenVault, ciphertext stored in calendar_connections.credentials_ref).
 * calendar_connections is server-written, so these use the service-role client scoped by user.
 */
import type { Json, SylloClient } from "@syllo/database";
import {
  EncryptedTokenVault,
  importIcs,
  isTokenExpiring,
  type CalendarProvider,
  type EncryptedTokenStore,
  type EncryptionKey,
  type ImportedCalendarEvent,
  type OAuthTokens,
  type TokenRef,
} from "@syllo/integrations";
import { addDaysLocal } from "@syllo/utils";
import { ApiError } from "../errors";

/** Maps an imported event to a calendar_events upsert row (external, read-only in Werloo). */
export function importedEventRow(e: ImportedCalendarEvent, ctx: { userId: string; connectionId: string; calendarId: string; timezone: string }) {
  const timing =
    e.allDay && e.startDate
      ? { all_day: true, start_date: e.startDate, end_date: e.endDate ? addDaysLocal(e.endDate, -1) < e.startDate ? e.startDate : addDaysLocal(e.endDate, -1) : e.startDate, starts_at: null, ends_at: null }
      : { all_day: false, start_date: null, end_date: null, starts_at: e.start, ends_at: e.end && e.start && e.end > e.start ? e.end : new Date(Date.parse(e.start ?? "") + 30 * 60_000).toISOString() };
  return {
    user_id: ctx.userId,
    connection_id: ctx.connectionId,
    owner: "external" as const,
    external_calendar_id: ctx.calendarId,
    external_event_id: e.externalId.slice(0, 500),
    external_etag: e.version,
    title: (e.title || "—").slice(0, 300),
    description: e.description,
    location: e.location?.slice(0, 200) ?? null,
    timezone: e.timezone ?? ctx.timezone,
    event_type: e.eventType,
    is_cancelled: e.status === "cancelled",
    is_fixed: true,
    ...timing,
  };
}

async function ensureConnection(admin: SylloClient, userId: string, provider: "ics" | "google", displayName: string, extra: Record<string, unknown> = {}) {
  const existing = (await admin.from("calendar_connections").select("id").eq("user_id", userId).eq("provider", provider).eq("display_name", displayName).maybeSingle()).data;
  if (existing) return existing.id;
  const { data, error } = await admin
    .from("calendar_connections")
    .insert({ user_id: userId, provider, display_name: displayName.slice(0, 120), status: "active", sync_direction: "import", ...extra } as never)
    .select("id")
    .single();
  if (error || !data) throw new ApiError("internal", "Could not create the calendar connection.");
  return (data as { id: string }).id;
}

/** Imports an .ics file. Re-importing the same file updates events instead of duplicating them. */
export async function importIcsFile(admin: SylloClient, userId: string, input: { text: string; fileName: string; timezone: string; now: Date }) {
  const result = importIcs(input.text, {
    range: { from: new Date(input.now.getTime() - 30 * 86_400_000).toISOString(), to: new Date(input.now.getTime() + 365 * 86_400_000).toISOString() },
    defaultTimezone: input.timezone,
  });
  const name = (result.calendarName || input.fileName.replace(/\.ics$/i, "") || "Calendar").slice(0, 120);
  const connectionId = await ensureConnection(admin, userId, "ics", name);
  const rows = result.events.map((e) => importedEventRow(e, { userId, connectionId, calendarId: "ics", timezone: input.timezone }));
  let imported = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const { error, data } = await admin
      .from("calendar_events")
      .upsert(rows.slice(i, i + 200), { onConflict: "connection_id,external_calendar_id,external_event_id" })
      .select("id");
    if (error) throw new ApiError("internal", "Could not save the imported events.");
    imported += data?.length ?? 0;
  }
  await admin.from("calendar_connections").update({ last_synced_at: input.now.toISOString(), last_error: null }).eq("id", connectionId).eq("user_id", userId);
  return { connectionId, calendarName: name, imported, warnings: result.warnings, stats: result.stats };
}

/** EncryptedTokenStore on calendar_connections.credentials_ref (ciphertext only). */
export class ConnectionTokenStore implements EncryptedTokenStore {
  constructor(private readonly admin: SylloClient) {}
  async get(ref: TokenRef) {
    const { data } = await this.admin.from("calendar_connections").select("credentials_ref").eq("id", ref.accountId).eq("user_id", ref.userId).maybeSingle();
    return data?.credentials_ref ?? null;
  }
  async put(ref: TokenRef, ciphertext: string) {
    await this.admin.from("calendar_connections").update({ credentials_ref: ciphertext }).eq("id", ref.accountId).eq("user_id", ref.userId);
  }
  async delete(ref: TokenRef) {
    await this.admin.from("calendar_connections").update({ credentials_ref: null, status: "revoked" }).eq("id", ref.accountId).eq("user_id", ref.userId);
  }
}

export async function connectGoogle(admin: SylloClient, keys: readonly EncryptionKey[], userId: string, tokens: OAuthTokens, provider: CalendarProvider, now: Date) {
  const calendars = await provider.listCalendars(tokens);
  const primary = calendars.find((c) => c.primary) ?? calendars[0];
  const connectionId = await ensureConnection(admin, userId, "google", primary?.name ?? "Google Calendar", {
    scopes: tokens.scope ? tokens.scope.split(" ") : [],
    selected_calendars: (primary ? [{ id: primary.id, name: primary.name }] : []) as unknown as Json,
  });
  const vault = new EncryptedTokenVault(new ConnectionTokenStore(admin), keys);
  await vault.save({ userId, provider: "google", accountId: connectionId }, tokens);
  await admin.from("calendar_connections").update({ status: "active", last_error: null }).eq("id", connectionId).eq("user_id", userId);
  const sync = await syncCalendarConnection(admin, keys, userId, connectionId, provider, now);
  return { connectionId, ...sync };
}

/**
 * Account deletion: revokes the student's Google Calendar grants at Google, so deleting the
 * account also ends Werloo's access there (the encrypted tokens themselves disappear with the rows).
 * Best effort and never throws: a failed revocation must not block deletion.
 */
export async function revokeGoogleConnections(
  admin: SylloClient,
  keys: readonly EncryptionKey[],
  userId: string,
  provider: { disconnect(tokens: OAuthTokens): Promise<void> },
): Promise<{ revoked: number; failed: number }> {
  let revoked = 0;
  let failed = 0;
  const { data } = await admin.from("calendar_connections").select("id").eq("user_id", userId).eq("provider", "google").not("credentials_ref", "is", null);
  const vault = new EncryptedTokenVault(new ConnectionTokenStore(admin), keys);
  for (const row of data ?? []) {
    try {
      const tokens = await vault.load({ userId, provider: "google", accountId: row.id });
      if (tokens) await provider.disconnect(tokens);
      revoked++;
    } catch {
      failed++;
    }
  }
  return { revoked, failed };
}

/** Pulls events (incremental with the stored sync cursor) into calendar_events. */
export async function syncCalendarConnection(admin: SylloClient, keys: readonly EncryptionKey[], userId: string, connectionId: string, provider: CalendarProvider, now: Date) {
  const vault = new EncryptedTokenVault(new ConnectionTokenStore(admin), keys);
  const ref = { userId, provider: provider.id, accountId: connectionId };
  let tokens = await vault.load(ref);
  if (!tokens) throw new ApiError("conflict", "The calendar is not connected.");
  if (isTokenExpiring(tokens, now) && tokens.refreshToken) {
    tokens = await provider.refresh(tokens.refreshToken);
    await vault.save(ref, tokens);
  }
  const conn = (await admin.from("calendar_connections").select("*").eq("id", connectionId).eq("user_id", userId).single()).data;
  const calendars = ((conn?.selected_calendars ?? []) as Array<{ id: string }>).map((c) => c.id);
  const tz = (await admin.from("profiles").select("timezone").eq("user_id", userId).maybeSingle()).data?.timezone ?? "Europe/Riga";
  let imported = 0;
  let deleted = 0;
  let cursor: string | null = conn?.sync_cursor ?? null;
  for (const calendarId of calendars) {
    const res = await provider.listEvents(tokens, calendarId, { from: new Date(now.getTime() - 30 * 86_400_000).toISOString(), to: new Date(now.getTime() + 180 * 86_400_000).toISOString() }, { syncToken: cursor });
    const rows = res.events.map((e) => importedEventRow(e, { userId, connectionId, calendarId, timezone: tz }));
    if (rows.length) {
      const up = await admin.from("calendar_events").upsert(rows, { onConflict: "connection_id,external_calendar_id,external_event_id" }).select("id");
      imported += up.data?.length ?? 0;
    }
    if (res.deletedExternalIds.length) {
      await admin.from("calendar_events").update({ deleted_at: now.toISOString() }).eq("connection_id", connectionId).eq("user_id", userId).in("external_event_id", res.deletedExternalIds);
      deleted += res.deletedExternalIds.length;
    }
    cursor = res.nextSyncToken;
  }
  await admin.from("calendar_connections").update({ sync_cursor: cursor, last_synced_at: now.toISOString(), last_error: null }).eq("id", connectionId).eq("user_id", userId);
  return { imported, deleted };
}
