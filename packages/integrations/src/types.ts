/**
 * Provider contracts for school systems and external calendars. Every provider reports an
 * honest availability; when unavailable, every data method throws IntegrationUnavailableError.
 */
import type { EventType, IntegrationAvailability } from "@syllo/types";

export type { IntegrationAvailability };

export interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}

export interface ProviderAvailability {
  availability: IntegrationAvailability;
  /** i18n key explaining the state (always present unless "available"). */
  reason: MessageRef | null;
}

export type ConnectionState = "not_connected" | "connected" | "expired" | "error" | "revoked";

export interface ConnectionStatus {
  state: ConnectionState;
  lastSyncAt: string | null;
  message: MessageRef | null;
}

export interface DateRange {
  /** ISO instant (inclusive). */
  from: string;
  /** ISO instant (exclusive). */
  to: string;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  /** ISO instant. */
  expiresAt: string | null;
  scope: string | null;
  tokenType: string;
}

export interface AuthorizeUrlRequest {
  redirectUri: string;
  /** Opaque CSRF state (store server-side, compare on callback). */
  state: string;
  /** PKCE S256 code challenge. */
  codeChallenge?: string;
  loginHint?: string;
}

export interface CodeExchangeRequest {
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}

// ── Calendars ──────────────────────────────────────────────────────────────

export interface ExternalCalendar {
  id: string;
  name: string;
  primary: boolean;
  readOnly: boolean;
  color: string | null;
  timezone: string | null;
}

/** Normalised event coming from ICS / Google / Outlook / device calendars. */
export interface ImportedCalendarEvent {
  /** Stable id: provider UID (+ "::" + recurrence id for instances of a series). */
  externalId: string;
  uid: string;
  recurrenceId: string | null;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  /** ISO instant for timed events; null for all-day. */
  start: string | null;
  end: string | null;
  /** 'YYYY-MM-DD' for all-day events (end exclusive). */
  startDate: string | null;
  endDate: string | null;
  /** IANA zone the event was defined in (null = UTC/unknown). */
  timezone: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  eventType: EventType;
  eventTypeConfidence: number;
  isRecurringInstance: boolean;
  /** Provider-specific change marker (etag / sequence / lastModified). */
  version: string | null;
  sourceUrl: string | null;
}

export interface EventListResult {
  events: ImportedCalendarEvent[];
  /** Ids of events deleted since the last incremental sync. */
  deletedExternalIds: string[];
  /** Token for the next incremental sync (Google syncToken / Graph deltaLink). */
  nextSyncToken: string | null;
}

export interface SylloEventWrite {
  title: string;
  description?: string | null;
  location?: string | null;
  allDay: boolean;
  /** ISO instants (timed) */
  start?: string;
  end?: string;
  /** 'YYYY-MM-DD' (all-day, end exclusive) */
  startDate?: string;
  endDate?: string;
  timezone: string;
  /** Zerrlo event id, stored in the external event for round-tripping. */
  sylloEventId: string;
}

/**
 * External-calendar writes (create/update/delete) MUST only be called after the student
 * confirmed them (AI confirmation policy "external_calendar_write" / explicit UI action).
 */
export interface CalendarProvider {
  readonly id: "google" | "microsoft" | "ics" | "device";
  availability(): ProviderAvailability;
  authorizeUrl(req: AuthorizeUrlRequest): string;
  exchangeCode(req: CodeExchangeRequest): Promise<OAuthTokens>;
  refresh(refreshToken: string): Promise<OAuthTokens>;
  listCalendars(tokens: OAuthTokens): Promise<ExternalCalendar[]>;
  listEvents(tokens: OAuthTokens, calendarId: string, range: DateRange, options?: { syncToken?: string | null }): Promise<EventListResult>;
  createEvent(tokens: OAuthTokens, calendarId: string, event: SylloEventWrite): Promise<{ externalId: string; version: string | null }>;
  updateEvent(tokens: OAuthTokens, calendarId: string, externalId: string, event: Partial<SylloEventWrite>): Promise<{ version: string | null }>;
  deleteEvent(tokens: OAuthTokens, calendarId: string, externalId: string): Promise<void>;
  getStatus(tokens: OAuthTokens | null): Promise<ConnectionStatus>;
  disconnect(tokens: OAuthTokens): Promise<void>;
}

// ── School systems ─────────────────────────────────────────────────────────

export interface SchoolLesson {
  externalId: string;
  date: string;
  lessonNumber: number | null;
  startTime: string | null;
  endTime: string | null;
  subject: string;
  teacher: string | null;
  room: string | null;
  cancelled: boolean;
}

export interface SchoolHomework {
  externalId: string;
  subject: string;
  /** Teacher's text, verbatim. */
  originalInstructions: string;
  issuedDate: string | null;
  dueDate: string | null;
  attachments: Array<{ externalId: string; name: string }>;
}

export interface SchoolAssessment {
  externalId: string;
  subject: string;
  title: string;
  kind: "test" | "formative_assessment" | "summative_assessment" | "exam" | "other";
  date: string | null;
  topics: string[];
}

export interface SchoolGrade {
  externalId: string;
  subject: string;
  value: string;
  date: string;
  comment: string | null;
}

export interface ScheduleChange {
  kind: "lesson_cancelled" | "lesson_moved" | "room_changed" | "teacher_changed" | "lesson_added";
  lesson: SchoolLesson;
  previous: SchoolLesson | null;
}

export interface SchoolProvider {
  readonly id: "eklase" | "mykoob" | "google_classroom" | "teams_education" | "moodle";
  availability(): ProviderAvailability;
  /** Official OAuth-style authorisation URL. Zerrlo never collects school passwords. */
  authorizeUrl(req: AuthorizeUrlRequest): string;
  handleCallback(req: CodeExchangeRequest): Promise<OAuthTokens>;
  getTimetable(tokens: OAuthTokens, range: { from: string; to: string }): Promise<SchoolLesson[]>;
  getHomework(tokens: OAuthTokens, range: { from: string; to: string }): Promise<SchoolHomework[]>;
  getAssessments(tokens: OAuthTokens, range: { from: string; to: string }): Promise<SchoolAssessment[]>;
  getGrades(tokens: OAuthTokens, range: { from: string; to: string }): Promise<SchoolGrade[]>;
  getAttachments(tokens: OAuthTokens, homeworkExternalId: string): Promise<Array<{ externalId: string; name: string; downloadUrl: string }>>;
  detectScheduleChanges(previous: readonly SchoolLesson[], current: readonly SchoolLesson[]): ScheduleChange[];
  getStatus(tokens: OAuthTokens | null): Promise<ConnectionStatus>;
  disconnect(tokens: OAuthTokens): Promise<void>;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type EnvLike = Readonly<Record<string, string | undefined>>;
