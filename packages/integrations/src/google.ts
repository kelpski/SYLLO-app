/**
 * Google Calendar provider (REST v3 via fetch). Requires GOOGLE_CALENDAR_CLIENT_ID and
 * GOOGLE_CALENDAR_CLIENT_SECRET; otherwise availability = requires_configuration and every
 * method throws IntegrationUnavailableError. Uses OAuth 2 with offline access + PKCE.
 */
import { guessEventType } from "./eventType";
import { IntegrationError, IntegrationUnavailableError } from "./errors";
import { requestJson } from "./http";
import { isTokenExpiring, postTokenRequest } from "./oauth";
import type {
  AuthorizeUrlRequest,
  CalendarProvider,
  CodeExchangeRequest,
  ConnectionStatus,
  DateRange,
  EnvLike,
  EventListResult,
  ExternalCalendar,
  FetchLike,
  ImportedCalendarEvent,
  OAuthTokens,
  ProviderAvailability,
  SylloEventWrite,
} from "./types";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const GOOGLE_API = "https://www.googleapis.com/calendar/v3";
export const GOOGLE_SCOPES_READ = ["https://www.googleapis.com/auth/calendar.readonly"];
export const GOOGLE_SCOPES_WRITE = [...GOOGLE_SCOPES_READ, "https://www.googleapis.com/auth/calendar.events"];

export interface GoogleCalendarConfig {
  clientId: string | null;
  clientSecret: string | null;
  /** Request write scope (calendar.events) — needed to export Werloo sessions to Google. */
  writeAccess: boolean;
}

export function loadGoogleCalendarConfig(env: EnvLike): GoogleCalendarConfig {
  return {
    clientId: env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || null,
    clientSecret: env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() || null,
    writeAccess: env.GOOGLE_CALENDAR_WRITE_ENABLED?.trim() === "true",
  };
}

interface GoogleDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}
interface GoogleEvent {
  id: string;
  status?: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleDateTime;
  end?: GoogleDateTime;
  recurringEventId?: string;
  originalStartTime?: GoogleDateTime;
  etag?: string;
  htmlLink?: string;
  iCalUID?: string;
}
interface GoogleEventsPage {
  items?: GoogleEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
  timeZone?: string;
}

export class GoogleCalendarProvider implements CalendarProvider {
  readonly id = "google" as const;
  private readonly fetchFn: FetchLike;
  private readonly now: () => Date;

  constructor(
    private readonly config: GoogleCalendarConfig,
    deps: { fetch?: FetchLike; now?: () => Date } = {},
  ) {
    this.fetchFn = deps.fetch ?? ((input, init) => fetch(input, init));
    this.now = deps.now ?? (() => new Date());
  }

  availability(): ProviderAvailability {
    return this.config.clientId && this.config.clientSecret
      ? { availability: "available", reason: null }
      : { availability: "requires_configuration", reason: { key: "integrations.google.requiresConfiguration" } };
  }

  private creds(): { clientId: string; clientSecret: string } {
    const a = this.availability();
    if (a.availability !== "available" || !this.config.clientId || !this.config.clientSecret) {
      throw new IntegrationUnavailableError("google", "requires_configuration", a.reason!);
    }
    return { clientId: this.config.clientId, clientSecret: this.config.clientSecret };
  }

  authorizeUrl(req: AuthorizeUrlRequest): string {
    const { clientId } = this.creds();
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", (this.config.writeAccess ? GOOGLE_SCOPES_WRITE : GOOGLE_SCOPES_READ).join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", req.state);
    if (req.codeChallenge) {
      url.searchParams.set("code_challenge", req.codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
    }
    if (req.loginHint) url.searchParams.set("login_hint", req.loginHint);
    return url.toString();
  }

  async exchangeCode(req: CodeExchangeRequest): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.creds();
    return postTokenRequest(
      this.fetchFn,
      GOOGLE_TOKEN_URL,
      {
        grant_type: "authorization_code",
        code: req.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: req.redirectUri,
        ...(req.codeVerifier ? { code_verifier: req.codeVerifier } : {}),
      },
      "google",
      this.now,
    );
  }

  async refresh(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.creds();
    const tokens = await postTokenRequest(
      this.fetchFn,
      GOOGLE_TOKEN_URL,
      { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret },
      "google",
      this.now,
    );
    // Google does not return a new refresh token on refresh — keep the existing one.
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async listCalendars(tokens: OAuthTokens): Promise<ExternalCalendar[]> {
    this.creds();
    const out: ExternalCalendar[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${GOOGLE_API}/users/me/calendarList`);
      url.searchParams.set("maxResults", "250");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = await requestJson<{ items?: Array<{ id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole?: string; backgroundColor?: string; timeZone?: string }>; nextPageToken?: string }>(
        this.fetchFn,
        url.toString(),
        { accessToken: tokens.accessToken },
        "google",
      );
      for (const c of page.items ?? []) {
        out.push({
          id: c.id,
          name: c.summaryOverride ?? c.summary ?? c.id,
          primary: c.primary === true,
          readOnly: c.accessRole !== "owner" && c.accessRole !== "writer",
          color: c.backgroundColor ?? null,
          timezone: c.timeZone ?? null,
        });
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return out;
  }

  async listEvents(tokens: OAuthTokens, calendarId: string, range: DateRange, options: { syncToken?: string | null } = {}): Promise<EventListResult> {
    this.creds();
    const events: ImportedCalendarEvent[] = [];
    const deleted: string[] = [];
    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;
    do {
      const url = new URL(`${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events`);
      url.searchParams.set("singleEvents", "true");
      url.searchParams.set("maxResults", "250");
      if (options.syncToken) {
        // Incremental sync: timeMin/timeMax/orderBy are not allowed with syncToken.
        url.searchParams.set("syncToken", options.syncToken);
      } else {
        url.searchParams.set("timeMin", range.from);
        url.searchParams.set("timeMax", range.to);
        url.searchParams.set("orderBy", "startTime");
      }
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = await requestJson<GoogleEventsPage>(this.fetchFn, url.toString(), { accessToken: tokens.accessToken }, "google");
      for (const item of page.items ?? []) {
        if (item.status === "cancelled") deleted.push(item.id);
        else {
          const mapped = mapGoogleEvent(item, page.timeZone ?? null);
          if (mapped) events.push(mapped);
        }
      }
      pageToken = page.nextPageToken;
      nextSyncToken = page.nextSyncToken ?? nextSyncToken;
    } while (pageToken);
    return { events, deletedExternalIds: deleted, nextSyncToken };
  }

  async createEvent(tokens: OAuthTokens, calendarId: string, event: SylloEventWrite): Promise<{ externalId: string; version: string | null }> {
    this.creds();
    const res = await requestJson<GoogleEvent>(
      this.fetchFn,
      `${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events`,
      { method: "POST", accessToken: tokens.accessToken, body: JSON.stringify(toGoogleBody(event)) },
      "google",
    );
    return { externalId: res.id, version: res.etag ?? null };
  }

  async updateEvent(tokens: OAuthTokens, calendarId: string, externalId: string, event: Partial<SylloEventWrite>): Promise<{ version: string | null }> {
    this.creds();
    const res = await requestJson<GoogleEvent>(
      this.fetchFn,
      `${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalId)}`,
      { method: "PATCH", accessToken: tokens.accessToken, body: JSON.stringify(toGoogleBody(event)) },
      "google",
    );
    return { version: res.etag ?? null };
  }

  async deleteEvent(tokens: OAuthTokens, calendarId: string, externalId: string): Promise<void> {
    this.creds();
    try {
      await requestJson<void>(
        this.fetchFn,
        `${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalId)}`,
        { method: "DELETE", accessToken: tokens.accessToken },
        "google",
      );
    } catch (error) {
      // Already gone (404 / 410) is success for a delete.
      if (error instanceof IntegrationError && (error.code === "not_found" || error.code === "sync_token_invalid")) return;
      throw error;
    }
  }

  async getStatus(tokens: OAuthTokens | null): Promise<ConnectionStatus> {
    if (this.availability().availability !== "available") {
      return { state: "not_connected", lastSyncAt: null, message: { key: "integrations.google.requiresConfiguration" } };
    }
    if (!tokens) return { state: "not_connected", lastSyncAt: null, message: null };
    if (isTokenExpiring(tokens, this.now(), 0) && !tokens.refreshToken) {
      return { state: "expired", lastSyncAt: null, message: { key: "integrations.status.reconnectRequired" } };
    }
    return { state: "connected", lastSyncAt: null, message: null };
  }

  async disconnect(tokens: OAuthTokens): Promise<void> {
    this.creds();
    const token = tokens.refreshToken ?? tokens.accessToken;
    const res = await this.fetchFn(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    // 400 invalid_token = already revoked; treat as disconnected.
    if (!res.ok && res.status !== 400) throw new IntegrationError(`google: revoke failed (${res.status})`, "provider_error", res.status);
  }
}

export function mapGoogleEvent(item: GoogleEvent, calendarTz: string | null): ImportedCalendarEvent | null {
  if (!item.start) return null;
  const title = item.summary?.trim() || "(untitled)";
  const guess = guessEventType(title, item.description, item.location);
  const allDay = Boolean(item.start.date);
  return {
    externalId: item.id,
    uid: item.iCalUID ?? item.recurringEventId ?? item.id,
    recurrenceId: item.originalStartTime ? (item.originalStartTime.dateTime ?? item.originalStartTime.date ?? null) : null,
    title,
    description: item.description?.trim() || null,
    location: item.location?.trim() || null,
    allDay,
    start: allDay ? null : new Date(item.start.dateTime!).toISOString(),
    end: allDay ? null : new Date(item.end?.dateTime ?? item.start.dateTime!).toISOString(),
    startDate: allDay ? item.start.date! : null,
    endDate: allDay ? (item.end?.date ?? item.start.date!) : null,
    timezone: item.start.timeZone ?? calendarTz,
    status: item.status === "tentative" ? "tentative" : "confirmed",
    eventType: guess.type,
    eventTypeConfidence: guess.confidence,
    isRecurringInstance: Boolean(item.recurringEventId),
    version: item.etag ?? null,
    sourceUrl: item.htmlLink ?? null,
  };
}

function toGoogleBody(e: Partial<SylloEventWrite>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (e.title !== undefined) body.summary = e.title;
  if (e.description !== undefined) body.description = e.description ?? "";
  if (e.location !== undefined) body.location = e.location ?? "";
  if (e.allDay && e.startDate) {
    body.start = { date: e.startDate };
    body.end = { date: e.endDate ?? e.startDate };
  } else if (e.start) {
    body.start = { dateTime: e.start, ...(e.timezone ? { timeZone: e.timezone } : {}) };
    body.end = { dateTime: e.end ?? e.start, ...(e.timezone ? { timeZone: e.timezone } : {}) };
  }
  if (e.sylloEventId) body.extendedProperties = { private: { sylloEventId: e.sylloEventId } };
  return body;
}
