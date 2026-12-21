/**
 * Outlook / Microsoft 365 calendar via Microsoft Graph v1.0. Requires MICROSOFT_CLIENT_ID and
 * MICROSOFT_CLIENT_SECRET (MICROSOFT_TENANT_ID defaults to "common"); otherwise
 * requires_configuration. Uses calendarView/delta for windowed incremental sync.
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

export const GRAPH_API = "https://graph.microsoft.com/v1.0";
export const MS_SCOPES_READ = ["offline_access", "User.Read", "Calendars.Read"];
export const MS_SCOPES_WRITE = ["offline_access", "User.Read", "Calendars.ReadWrite"];

export interface MicrosoftCalendarConfig {
  clientId: string | null;
  clientSecret: string | null;
  tenant: string;
  writeAccess: boolean;
}

export function loadMicrosoftCalendarConfig(env: EnvLike): MicrosoftCalendarConfig {
  return {
    clientId: env.MICROSOFT_CLIENT_ID?.trim() || null,
    clientSecret: env.MICROSOFT_CLIENT_SECRET?.trim() || null,
    tenant: env.MICROSOFT_TENANT_ID?.trim() || "common",
    writeAccess: env.MICROSOFT_CALENDAR_WRITE_ENABLED?.trim() === "true",
  };
}

interface GraphDateTime {
  dateTime: string;
  timeZone: string;
}
interface GraphEvent {
  id: string;
  subject?: string;
  bodyPreview?: string;
  location?: { displayName?: string };
  start?: GraphDateTime;
  end?: GraphDateTime;
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  seriesMasterId?: string | null;
  type?: "singleInstance" | "occurrence" | "exception" | "seriesMaster";
  originalStart?: string;
  changeKey?: string;
  webLink?: string;
  iCalUId?: string;
  "@removed"?: { reason: string };
}
interface GraphPage<T> {
  value?: T[];
  "@odata.nextLink"?: string;
  "@odata.deltaLink"?: string;
}

export class MicrosoftCalendarProvider implements CalendarProvider {
  readonly id = "microsoft" as const;
  private readonly fetchFn: FetchLike;
  private readonly now: () => Date;

  constructor(
    private readonly config: MicrosoftCalendarConfig,
    deps: { fetch?: FetchLike; now?: () => Date } = {},
  ) {
    this.fetchFn = deps.fetch ?? ((input, init) => fetch(input, init));
    this.now = deps.now ?? (() => new Date());
  }

  availability(): ProviderAvailability {
    return this.config.clientId && this.config.clientSecret
      ? { availability: "available", reason: null }
      : { availability: "requires_configuration", reason: { key: "integrations.microsoft.requiresConfiguration" } };
  }

  private creds(): { clientId: string; clientSecret: string } {
    const a = this.availability();
    if (a.availability !== "available" || !this.config.clientId || !this.config.clientSecret) {
      throw new IntegrationUnavailableError("microsoft", "requires_configuration", a.reason!);
    }
    return { clientId: this.config.clientId, clientSecret: this.config.clientSecret };
  }

  private scopes(): string {
    return (this.config.writeAccess ? MS_SCOPES_WRITE : MS_SCOPES_READ).join(" ");
  }

  private tokenUrl(): string {
    return `https://login.microsoftonline.com/${encodeURIComponent(this.config.tenant)}/oauth2/v2.0/token`;
  }

  authorizeUrl(req: AuthorizeUrlRequest): string {
    const { clientId } = this.creds();
    const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(this.config.tenant)}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("response_mode", "query");
    url.searchParams.set("scope", this.scopes());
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
      this.tokenUrl(),
      {
        grant_type: "authorization_code",
        code: req.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: req.redirectUri,
        scope: this.scopes(),
        ...(req.codeVerifier ? { code_verifier: req.codeVerifier } : {}),
      },
      "microsoft",
      this.now,
    );
  }

  async refresh(refreshToken: string): Promise<OAuthTokens> {
    const { clientId, clientSecret } = this.creds();
    const tokens = await postTokenRequest(
      this.fetchFn,
      this.tokenUrl(),
      { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, scope: this.scopes() },
      "microsoft",
      this.now,
    );
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  async listCalendars(tokens: OAuthTokens): Promise<ExternalCalendar[]> {
    this.creds();
    const out: ExternalCalendar[] = [];
    let url: string | undefined = `${GRAPH_API}/me/calendars?$top=100`;
    while (url) {
      const page: GraphPage<{ id: string; name?: string; isDefaultCalendar?: boolean; canEdit?: boolean; hexColor?: string }> = await requestJson(
        this.fetchFn,
        url,
        { accessToken: tokens.accessToken },
        "microsoft",
      );
      for (const c of page.value ?? []) {
        out.push({ id: c.id, name: c.name ?? c.id, primary: c.isDefaultCalendar === true, readOnly: c.canEdit === false, color: c.hexColor || null, timezone: null });
      }
      url = page["@odata.nextLink"];
    }
    return out;
  }

  /** `syncToken` is the Graph deltaLink returned by the previous call. */
  async listEvents(tokens: OAuthTokens, calendarId: string, range: DateRange, options: { syncToken?: string | null } = {}): Promise<EventListResult> {
    this.creds();
    const events: ImportedCalendarEvent[] = [];
    const deleted: string[] = [];
    let url: string | undefined;
    if (options.syncToken) {
      if (!options.syncToken.startsWith(`${GRAPH_API}/`)) throw new IntegrationError("microsoft: invalid delta link", "sync_token_invalid");
      url = options.syncToken;
    } else {
      const u = new URL(`${GRAPH_API}/me/calendars/${encodeURIComponent(calendarId)}/calendarView/delta`);
      u.searchParams.set("startDateTime", range.from);
      u.searchParams.set("endDateTime", range.to);
      url = u.toString();
    }
    let deltaLink: string | null = null;
    while (url) {
      const page: GraphPage<GraphEvent> = await requestJson(
        this.fetchFn,
        url,
        { accessToken: tokens.accessToken, headers: { prefer: 'outlook.timezone="UTC", odata.maxpagesize=100' } },
        "microsoft",
      );
      for (const item of page.value ?? []) {
        if (item["@removed"] || item.isCancelled) deleted.push(item.id);
        else if (item.type !== "seriesMaster") {
          const mapped = mapGraphEvent(item);
          if (mapped) events.push(mapped);
        }
      }
      url = page["@odata.nextLink"];
      deltaLink = page["@odata.deltaLink"] ?? deltaLink;
    }
    return { events, deletedExternalIds: deleted, nextSyncToken: deltaLink };
  }

  async createEvent(tokens: OAuthTokens, calendarId: string, event: SylloEventWrite): Promise<{ externalId: string; version: string | null }> {
    this.creds();
    const res = await requestJson<GraphEvent>(
      this.fetchFn,
      `${GRAPH_API}/me/calendars/${encodeURIComponent(calendarId)}/events`,
      // transactionId makes creation idempotent if the request is retried.
      { method: "POST", accessToken: tokens.accessToken, body: JSON.stringify({ ...toGraphBody(event), transactionId: event.sylloEventId }) },
      "microsoft",
    );
    return { externalId: res.id, version: res.changeKey ?? null };
  }

  async updateEvent(tokens: OAuthTokens, _calendarId: string, externalId: string, event: Partial<SylloEventWrite>): Promise<{ version: string | null }> {
    this.creds();
    const res = await requestJson<GraphEvent>(
      this.fetchFn,
      `${GRAPH_API}/me/events/${encodeURIComponent(externalId)}`,
      { method: "PATCH", accessToken: tokens.accessToken, body: JSON.stringify(toGraphBody(event)) },
      "microsoft",
    );
    return { version: res.changeKey ?? null };
  }

  async deleteEvent(tokens: OAuthTokens, _calendarId: string, externalId: string): Promise<void> {
    this.creds();
    try {
      await requestJson<void>(this.fetchFn, `${GRAPH_API}/me/events/${encodeURIComponent(externalId)}`, { method: "DELETE", accessToken: tokens.accessToken }, "microsoft");
    } catch (error) {
      if (error instanceof IntegrationError && error.code === "not_found") return;
      throw error;
    }
  }

  async getStatus(tokens: OAuthTokens | null): Promise<ConnectionStatus> {
    if (this.availability().availability !== "available") {
      return { state: "not_connected", lastSyncAt: null, message: { key: "integrations.microsoft.requiresConfiguration" } };
    }
    if (!tokens) return { state: "not_connected", lastSyncAt: null, message: null };
    if (isTokenExpiring(tokens, this.now(), 0) && !tokens.refreshToken) {
      return { state: "expired", lastSyncAt: null, message: { key: "integrations.status.reconnectRequired" } };
    }
    return { state: "connected", lastSyncAt: null, message: null };
  }

  /**
   * Microsoft identity platform has no per-token revocation endpoint for delegated tokens;
   * disconnecting deletes the stored tokens (caller) and the user can remove the app at
   * https://myapps.microsoft.com. Documented in docs/integrations.
   */
  async disconnect(_tokens: OAuthTokens): Promise<void> {
    this.creds();
  }
}

/** Graph returns "2026-12-21T15:00:00.0000000" (UTC due to the Prefer header). */
function graphUtc(dt: GraphDateTime): string {
  const base = dt.dateTime.replace(/(\.\d{3})\d*$/, "$1");
  const zoned = /Z|[+-]\d{2}:\d{2}$/.test(base) ? base : `${base}Z`;
  return new Date(zoned).toISOString();
}

export function mapGraphEvent(item: GraphEvent): ImportedCalendarEvent | null {
  if (!item.start) return null;
  const title = item.subject?.trim() || "(untitled)";
  const location = item.location?.displayName?.trim() || null;
  const description = item.bodyPreview?.trim() || null;
  const guess = guessEventType(title, description, location);
  const allDay = item.isAllDay === true;
  return {
    externalId: item.id,
    uid: item.iCalUId ?? item.seriesMasterId ?? item.id,
    recurrenceId: item.originalStart ?? null,
    title,
    description,
    location,
    allDay,
    start: allDay ? null : graphUtc(item.start),
    end: allDay ? null : graphUtc(item.end ?? item.start),
    startDate: allDay ? item.start.dateTime.slice(0, 10) : null,
    endDate: allDay ? (item.end ?? item.start).dateTime.slice(0, 10) : null,
    timezone: null,
    status: item.showAs === "tentative" ? "tentative" : "confirmed",
    eventType: guess.type,
    eventTypeConfidence: guess.confidence,
    isRecurringInstance: item.type === "occurrence" || item.type === "exception",
    version: item.changeKey ?? null,
    sourceUrl: item.webLink ?? null,
  };
}

function toGraphBody(e: Partial<SylloEventWrite>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (e.title !== undefined) body.subject = e.title;
  if (e.description !== undefined) body.body = { contentType: "text", content: e.description ?? "" };
  if (e.location !== undefined) body.location = { displayName: e.location ?? "" };
  if (e.allDay && e.startDate) {
    body.isAllDay = true;
    body.start = { dateTime: `${e.startDate}T00:00:00`, timeZone: e.timezone ?? "UTC" };
    body.end = { dateTime: `${e.endDate ?? e.startDate}T00:00:00`, timeZone: e.timezone ?? "UTC" };
  } else if (e.start) {
    body.isAllDay = false;
    body.start = { dateTime: new Date(e.start).toISOString().slice(0, 19), timeZone: "UTC" };
    body.end = { dateTime: new Date(e.end ?? e.start).toISOString().slice(0, 19), timeZone: "UTC" };
  }
  return body;
}
