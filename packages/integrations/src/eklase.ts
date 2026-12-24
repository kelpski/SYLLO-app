/**
 * E-klase provider — OFFICIAL ACCESS ONLY.
 *
 * Policy (non-negotiable):
 *  - No scraping, no unofficial/private endpoints, no reverse-engineered mobile APIs.
 *  - Zerrlo NEVER asks for or stores E-klase usernames/passwords.
 *  - The integration is gated by EKLASE_INTEGRATION_ENABLED (default false) AND official OAuth
 *    client credentials AND officially provided endpoint URLs (nothing is hard-coded).
 *
 * Status: there is no public E-klase API specification available to Zerrlo. With the flag on and
 * credentials configured, this class implements a standard OAuth 2.0 authorisation-code client
 * (authorizeUrl / handleCallback / refresh) against the configured URLs; the data methods stay
 * unavailable until the official API contract is received.
 *
 * TODO(eklase-official-api): once the official specification is provided:
 *   1. Map timetable → SchoolLesson, homework → SchoolHomework (keep teacher text verbatim),
 *      assessments ("pārbaudes darbi") → SchoolAssessment, marks → SchoolGrade.
 *   2. Implement attachment download via the official file endpoint (short-lived URLs only).
 *   3. Set EKLASE_DATA_API_IMPLEMENTED = true and add contract tests from the official samples.
 *   4. Respect the provider's rate limits, consent scopes and data-retention requirements.
 */
import { IntegrationUnavailableError } from "./errors";
import { postTokenRequest } from "./oauth";
import { detectScheduleChanges } from "./schoolChanges";
import type {
  AuthorizeUrlRequest,
  CodeExchangeRequest,
  ConnectionStatus,
  EnvLike,
  FetchLike,
  MessageRef,
  OAuthTokens,
  ProviderAvailability,
  ScheduleChange,
  SchoolAssessment,
  SchoolGrade,
  SchoolHomework,
  SchoolLesson,
  SchoolProvider,
} from "./types";

/** Flip only when the official data API has been implemented and contract-tested. */
export const EKLASE_DATA_API_IMPLEMENTED = false;

export const EKLASE_MESSAGES = {
  /** "Automatic E-klase synchronisation is currently unavailable. You can import your school information using screenshots or copied text." */
  unavailable: { key: "integrations.eklase.unavailable" },
  requiresConfiguration: { key: "integrations.eklase.requiresConfiguration" },
  apiSpecPending: { key: "integrations.eklase.apiSpecPending" },
} as const satisfies Record<string, MessageRef>;

export interface EklaseConfig {
  enabled: boolean;
  clientId: string | null;
  clientSecret: string | null;
  /** Officially provided endpoints — never hard-coded. */
  authorizeUrl: string | null;
  tokenUrl: string | null;
  apiBaseUrl: string | null;
  scopes: string[];
}

export function loadEklaseConfig(env: EnvLike): EklaseConfig {
  return {
    enabled: env.EKLASE_INTEGRATION_ENABLED?.trim().toLowerCase() === "true",
    clientId: env.EKLASE_CLIENT_ID?.trim() || null,
    clientSecret: env.EKLASE_CLIENT_SECRET?.trim() || null,
    authorizeUrl: env.EKLASE_AUTHORIZE_URL?.trim() || null,
    tokenUrl: env.EKLASE_TOKEN_URL?.trim() || null,
    apiBaseUrl: env.EKLASE_API_BASE_URL?.trim() || null,
    scopes: (env.EKLASE_SCOPES ?? "").split(/[\s,]+/).filter(Boolean),
  };
}

export class EklaseProvider implements SchoolProvider {
  readonly id = "eklase" as const;
  private readonly fetchFn: FetchLike;
  private readonly now: () => Date;

  constructor(
    private readonly config: EklaseConfig,
    deps: { fetch?: FetchLike; now?: () => Date } = {},
  ) {
    this.fetchFn = deps.fetch ?? ((input, init) => fetch(input, init));
    this.now = deps.now ?? (() => new Date());
  }

  private oauthConfigured(): boolean {
    const c = this.config;
    return Boolean(c.enabled && c.clientId && c.clientSecret && c.authorizeUrl && c.tokenUrl && c.apiBaseUrl);
  }

  availability(): ProviderAvailability {
    if (!this.config.enabled) return { availability: "unavailable", reason: EKLASE_MESSAGES.unavailable };
    if (!this.oauthConfigured()) return { availability: "requires_configuration", reason: EKLASE_MESSAGES.requiresConfiguration };
    if (!EKLASE_DATA_API_IMPLEMENTED) return { availability: "unavailable", reason: EKLASE_MESSAGES.apiSpecPending };
    return { availability: "available", reason: null };
  }

  private unavailable(): never {
    const a = this.availability();
    throw new IntegrationUnavailableError("eklase", a.availability === "available" ? "unavailable" : a.availability, a.reason ?? EKLASE_MESSAGES.unavailable);
  }

  /** Requires flag + official credentials; otherwise throws IntegrationUnavailableError. */
  private oauth(): { clientId: string; clientSecret: string; authorizeUrl: string; tokenUrl: string } {
    if (!this.oauthConfigured()) this.unavailable();
    const c = this.config;
    return { clientId: c.clientId!, clientSecret: c.clientSecret!, authorizeUrl: c.authorizeUrl!, tokenUrl: c.tokenUrl! };
  }

  authorizeUrl(req: AuthorizeUrlRequest): string {
    const c = this.oauth();
    const url = new URL(c.authorizeUrl);
    url.searchParams.set("client_id", c.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", req.redirectUri);
    url.searchParams.set("state", req.state);
    if (this.config.scopes.length) url.searchParams.set("scope", this.config.scopes.join(" "));
    if (req.codeChallenge) {
      url.searchParams.set("code_challenge", req.codeChallenge);
      url.searchParams.set("code_challenge_method", "S256");
    }
    return url.toString();
  }

  async handleCallback(req: CodeExchangeRequest): Promise<OAuthTokens> {
    const c = this.oauth();
    return postTokenRequest(
      this.fetchFn,
      c.tokenUrl,
      {
        grant_type: "authorization_code",
        code: req.code,
        redirect_uri: req.redirectUri,
        client_id: c.clientId,
        client_secret: c.clientSecret,
        ...(req.codeVerifier ? { code_verifier: req.codeVerifier } : {}),
      },
      "eklase",
      this.now,
    );
  }

  async refresh(refreshToken: string): Promise<OAuthTokens> {
    const c = this.oauth();
    const tokens = await postTokenRequest(
      this.fetchFn,
      c.tokenUrl,
      { grant_type: "refresh_token", refresh_token: refreshToken, client_id: c.clientId, client_secret: c.clientSecret },
      "eklase",
      this.now,
    );
    return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
  }

  // TODO(eklase-official-api): implement with the official contract. Until then: unavailable.
  async getTimetable(_tokens: OAuthTokens, _range: { from: string; to: string }): Promise<SchoolLesson[]> {
    return this.unavailable();
  }
  async getHomework(_tokens: OAuthTokens, _range: { from: string; to: string }): Promise<SchoolHomework[]> {
    return this.unavailable();
  }
  async getAssessments(_tokens: OAuthTokens, _range: { from: string; to: string }): Promise<SchoolAssessment[]> {
    return this.unavailable();
  }
  async getGrades(_tokens: OAuthTokens, _range: { from: string; to: string }): Promise<SchoolGrade[]> {
    return this.unavailable();
  }
  async getAttachments(_tokens: OAuthTokens, _homeworkExternalId: string): Promise<Array<{ externalId: string; name: string; downloadUrl: string }>> {
    return this.unavailable();
  }

  detectScheduleChanges(previous: readonly SchoolLesson[], current: readonly SchoolLesson[]): ScheduleChange[] {
    if (this.availability().availability !== "available") this.unavailable();
    return detectScheduleChanges(previous, current);
  }

  async getStatus(tokens: OAuthTokens | null): Promise<ConnectionStatus> {
    const a = this.availability();
    if (a.availability !== "available") return { state: "not_connected", lastSyncAt: null, message: a.reason };
    return { state: tokens ? "connected" : "not_connected", lastSyncAt: null, message: null };
  }

  async disconnect(_tokens: OAuthTokens): Promise<void> {
    // TODO(eklase-official-api): call the official revocation endpoint if one is provided.
    if (!this.oauthConfigured()) this.unavailable();
  }
}

/** School systems on the roadmap. Every method reports "planned" honestly. */
export class PlannedSchoolProvider implements SchoolProvider {
  constructor(readonly id: "mykoob" | "google_classroom" | "teams_education" | "moodle") {}
  private reason(): MessageRef {
    return { key: `integrations.${this.id}.planned` };
  }
  availability(): ProviderAvailability {
    return { availability: "planned", reason: this.reason() };
  }
  private planned(): never {
    throw new IntegrationUnavailableError(this.id, "planned", this.reason());
  }
  authorizeUrl(): string {
    return this.planned();
  }
  async handleCallback(): Promise<OAuthTokens> {
    return this.planned();
  }
  async getTimetable(): Promise<SchoolLesson[]> {
    return this.planned();
  }
  async getHomework(): Promise<SchoolHomework[]> {
    return this.planned();
  }
  async getAssessments(): Promise<SchoolAssessment[]> {
    return this.planned();
  }
  async getGrades(): Promise<SchoolGrade[]> {
    return this.planned();
  }
  async getAttachments(): Promise<Array<{ externalId: string; name: string; downloadUrl: string }>> {
    return this.planned();
  }
  detectScheduleChanges(): ScheduleChange[] {
    return this.planned();
  }
  async getStatus(): Promise<ConnectionStatus> {
    return { state: "not_connected", lastSyncAt: null, message: this.reason() };
  }
  async disconnect(): Promise<void> {
    return this.planned();
  }
}
