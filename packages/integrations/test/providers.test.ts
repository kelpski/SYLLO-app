import { describe, expect, it } from "vitest";
import { GoogleCalendarProvider, loadGoogleCalendarConfig } from "../src/google";
import { MicrosoftCalendarProvider, loadMicrosoftCalendarConfig } from "../src/microsoft";
import { IntegrationError, IntegrationUnavailableError } from "../src/errors";
import { createPkcePair, pkceChallenge } from "../src/oauth";
import type { OAuthTokens } from "../src/types";
import { mockFetch } from "./fetchMock";

const now = () => new Date("2026-12-21T10:00:00Z");
const tokens: OAuthTokens = { accessToken: "at", refreshToken: "rt", expiresAt: "2026-12-21T11:00:00Z", scope: null, tokenType: "Bearer" };
const env = { GOOGLE_CALENDAR_CLIENT_ID: "gid", GOOGLE_CALENDAR_CLIENT_SECRET: "gsecret", MICROSOFT_CLIENT_ID: "mid", MICROSOFT_CLIENT_SECRET: "msecret" };

describe("PKCE", () => {
  it("matches the RFC 7636 test vector", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    const p = await createPkcePair();
    expect(p.codeVerifier.length).toBeGreaterThanOrEqual(43);
  });
});

describe("GoogleCalendarProvider", () => {
  it("requires configuration without client credentials", async () => {
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig({}));
    expect(g.availability()).toEqual({ availability: "requires_configuration", reason: { key: "integrations.google.requiresConfiguration" } });
    expect(() => g.authorizeUrl({ redirectUri: "https://x/cb", state: "s" })).toThrow(IntegrationUnavailableError);
    await expect(g.listCalendars(tokens)).rejects.toBeInstanceOf(IntegrationUnavailableError);
  });

  it("builds an offline-access PKCE authorisation URL", () => {
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env));
    const url = new URL(g.authorizeUrl({ redirectUri: "https://app.zerrlo.example/api/v1/integrations/google/callback", state: "st", codeChallenge: "cc" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "gid",
      access_type: "offline",
      prompt: "consent",
      response_type: "code",
      state: "st",
      code_challenge: "cc",
      code_challenge_method: "S256",
      scope: "https://www.googleapis.com/auth/calendar.readonly",
    });
  });

  it("exchanges and refreshes tokens", async () => {
    const m = mockFetch([["POST https://oauth2.googleapis.com/token", (r) => ({ json: r.body!.includes("refresh_token=rt") ? { access_token: "at2", expires_in: 3600 } : { access_token: "at", refresh_token: "rt", expires_in: 3600, scope: "s" } })]]);
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env), { fetch: m.fetch, now });
    const t = await g.exchangeCode({ code: "c", redirectUri: "https://x/cb", codeVerifier: "v" });
    expect(t).toMatchObject({ accessToken: "at", refreshToken: "rt", expiresAt: "2026-12-21T11:00:00.000Z" });
    const body = new URLSearchParams(m.calls[0]!.body!);
    expect(Object.fromEntries(body)).toMatchObject({ grant_type: "authorization_code", code_verifier: "v", client_secret: "gsecret" });
    const r = await g.refresh("rt");
    expect(r).toMatchObject({ accessToken: "at2", refreshToken: "rt" });
  });

  it("lists events with singleEvents/time window, paginates and returns a sync token", async () => {
    const m = mockFetch([
      [
        "GET https://www.googleapis.com/calendar/v3/calendars/primary/events",
        (r) =>
          new URL(r.url).searchParams.get("pageToken")
            ? { json: { items: [{ id: "e2", status: "cancelled" }], nextSyncToken: "sync-1" } }
            : {
                json: {
                  timeZone: "Europe/Riga",
                  nextPageToken: "p2",
                  items: [
                    { id: "e1_20261221T150000Z", recurringEventId: "e1", summary: "Hokeja treniņš", start: { dateTime: "2026-12-21T17:00:00+02:00", timeZone: "Europe/Riga" }, end: { dateTime: "2026-12-21T18:30:00+02:00" }, etag: '"1"' },
                    { id: "a1", summary: "Brīvlaiks", start: { date: "2026-12-24" }, end: { date: "2027-01-04" } },
                  ],
                },
              },
      ],
    ]);
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env), { fetch: m.fetch, now });
    const res = await g.listEvents(tokens, "primary", { from: "2026-12-01T00:00:00Z", to: "2027-01-31T00:00:00Z" });
    const first = new URL(m.calls[0]!.url).searchParams;
    expect(Object.fromEntries(first)).toMatchObject({ singleEvents: "true", orderBy: "startTime", timeMin: "2026-12-01T00:00:00Z" });
    expect(m.calls[0]!.headers.authorization).toBe("Bearer at");
    expect(res.nextSyncToken).toBe("sync-1");
    expect(res.deletedExternalIds).toEqual(["e2"]);
    expect(res.events[0]).toMatchObject({ externalId: "e1_20261221T150000Z", start: "2026-12-21T15:00:00.000Z", eventType: "sports_training", isRecurringInstance: true });
    expect(res.events[1]).toMatchObject({ allDay: true, startDate: "2026-12-24", endDate: "2027-01-04" });
  });

  it("uses syncToken for incremental sync and surfaces 410 as sync_token_invalid", async () => {
    const m = mockFetch([["GET https://www.googleapis.com/calendar/v3/", () => ({ status: 410, json: { error: { message: "Sync token is no longer valid" } } })]]);
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env), { fetch: m.fetch, now });
    await expect(g.listEvents(tokens, "primary", { from: "a", to: "b" }, { syncToken: "old" })).rejects.toMatchObject({ code: "sync_token_invalid" });
    const params = new URL(m.calls[0]!.url).searchParams;
    expect(params.get("syncToken")).toBe("old");
    expect(params.get("timeMin")).toBeNull();
  });

  it("inserts, patches and deletes events", async () => {
    const m = mockFetch([
      ["POST https://www.googleapis.com/calendar/v3/calendars/primary/events", () => ({ json: { id: "new1", etag: '"e"' } })],
      ["PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/new1", () => ({ json: { id: "new1", etag: '"f"' } })],
      ["DELETE https://www.googleapis.com/calendar/v3/calendars/primary/events/new1", () => ({ status: 204 })],
      ["DELETE https://www.googleapis.com/calendar/v3/calendars/primary/events/gone", () => ({ status: 410, text: "gone" })],
    ]);
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env), { fetch: m.fetch, now });
    const created = await g.createEvent(tokens, "primary", { title: "Mācības: PD", allDay: false, start: "2026-12-22T15:00:00Z", end: "2026-12-22T16:00:00Z", timezone: "Europe/Riga", sylloEventId: "s1" });
    expect(created).toEqual({ externalId: "new1", version: '"e"' });
    expect(JSON.parse(m.calls[0]!.body!)).toMatchObject({ summary: "Mācības: PD", start: { dateTime: "2026-12-22T15:00:00Z", timeZone: "Europe/Riga" }, extendedProperties: { private: { sylloEventId: "s1" } } });
    await g.updateEvent(tokens, "primary", "new1", { title: "x" });
    await g.deleteEvent(tokens, "primary", "new1");
    await g.deleteEvent(tokens, "primary", "gone");
  });

  it("maps auth errors", async () => {
    const m = mockFetch([["GET https://www.googleapis.com/calendar/v3/users/me/calendarList", () => ({ status: 401, text: "{}" })]]);
    const g = new GoogleCalendarProvider(loadGoogleCalendarConfig(env), { fetch: m.fetch, now });
    const err = await g.listCalendars(tokens).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IntegrationError);
    expect((err as IntegrationError).messageKey).toBe("integrations.errors.auth_expired");
  });
});

describe("MicrosoftCalendarProvider", () => {
  it("requires configuration without MICROSOFT_* env", () => {
    expect(new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig({})).availability().availability).toBe("requires_configuration");
  });

  it("builds the authorise URL with offline_access", () => {
    const p = new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig(env));
    const url = new URL(p.authorizeUrl({ redirectUri: "https://x/cb", state: "s", codeChallenge: "c" }));
    expect(url.pathname).toBe("/common/oauth2/v2.0/authorize");
    expect(url.searchParams.get("scope")).toBe("offline_access User.Read Calendars.Read");
  });

  it("reads calendarView delta pages and returns the deltaLink", async () => {
    const m = mockFetch([
      [
        "GET https://graph.microsoft.com/v1.0/me/calendars/cal1/calendarView/delta",
        () => ({
          json: {
            value: [
              { id: "o1", subject: "Darba maiņa", start: { dateTime: "2026-12-22T14:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-12-22T18:00:00.0000000", timeZone: "UTC" }, type: "occurrence", changeKey: "ck" },
              { id: "r1", "@removed": { reason: "deleted" } },
            ],
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/next-page",
          },
        }),
      ],
      ["GET https://graph.microsoft.com/v1.0/next-page", () => ({ json: { value: [{ id: "ad", subject: "Ekskursija", isAllDay: true, start: { dateTime: "2027-01-10T00:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2027-01-11T00:00:00.0000000", timeZone: "UTC" } }], "@odata.deltaLink": "https://graph.microsoft.com/v1.0/delta?token=1" } })],
    ]);
    const p = new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig(env), { fetch: m.fetch, now });
    const res = await p.listEvents(tokens, "cal1", { from: "2026-12-01T00:00:00Z", to: "2027-02-01T00:00:00Z" });
    expect(m.calls[0]!.headers.prefer).toContain('outlook.timezone="UTC"');
    expect(res.events[0]).toMatchObject({ externalId: "o1", start: "2026-12-22T14:00:00.000Z", eventType: "work", isRecurringInstance: true });
    expect(res.events[1]).toMatchObject({ allDay: true, startDate: "2027-01-10", endDate: "2027-01-11", eventType: "travel" });
    expect(res.deletedExternalIds).toEqual(["r1"]);
    expect(res.nextSyncToken).toBe("https://graph.microsoft.com/v1.0/delta?token=1");
    await expect(p.listEvents(tokens, "cal1", { from: "", to: "" }, { syncToken: "https://evil.example/x" })).rejects.toMatchObject({ code: "sync_token_invalid" });
  });

  it("creates events idempotently with transactionId", async () => {
    const m = mockFetch([["POST https://graph.microsoft.com/v1.0/me/calendars/cal1/events", () => ({ json: { id: "x1", changeKey: "k" } })]]);
    const p = new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig(env), { fetch: m.fetch, now });
    await p.createEvent(tokens, "cal1", { title: "T", allDay: false, start: "2026-12-22T15:00:00Z", end: "2026-12-22T16:00:00Z", timezone: "Europe/Riga", sylloEventId: "s9" });
    expect(JSON.parse(m.calls[0]!.body!)).toMatchObject({ transactionId: "s9", start: { dateTime: "2026-12-22T15:00:00", timeZone: "UTC" } });
  });
});
