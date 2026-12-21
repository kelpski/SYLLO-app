/**
 * Integration catalogue — the single source of truth for which integrations exist and their
 * honest availability. Drives the in-app integrations screen and the marketing site's
 * integrations section.
 */
import { EklaseProvider, loadEklaseConfig, PlannedSchoolProvider } from "./eklase";
import { GoogleCalendarProvider, loadGoogleCalendarConfig } from "./google";
import { loadMicrosoftCalendarConfig, MicrosoftCalendarProvider } from "./microsoft";
import type { CalendarProvider, EnvLike, FetchLike, IntegrationAvailability, MessageRef, SchoolProvider } from "./types";

export type IntegrationId =
  | "manual"
  | "screenshot_import"
  | "text_import"
  | "pdf_import"
  | "ics_import"
  | "google_calendar"
  | "outlook_calendar"
  | "device_calendar"
  | "eklase"
  | "mykoob"
  | "google_classroom"
  | "teams_education"
  | "moodle";

export type IntegrationCategory = "input" | "calendar" | "school";
export type Platform = "web" | "ios" | "android";

export interface IntegrationCatalogEntry {
  id: IntegrationId;
  category: IntegrationCategory;
  availability: IntegrationAvailability;
  /** Why it is not available (i18n), null when available. */
  reason: MessageRef | null;
  nameKey: string;
  descriptionKey: string;
  /** Platforms where it can be used. */
  platforms: readonly Platform[];
  /** Two-way (read + write) when available. */
  direction: "import" | "two_way";
}

const ALL: readonly Platform[] = ["web", "ios", "android"];

export interface CatalogOptions {
  /** Platform asking; device calendar is only available on mobile. */
  platform?: Platform;
}

export function getIntegrationCatalog(env: EnvLike, options: CatalogOptions = {}): IntegrationCatalogEntry[] {
  const google = new GoogleCalendarProvider(loadGoogleCalendarConfig(env)).availability();
  const ms = new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig(env)).availability();
  const eklase = new EklaseProvider(loadEklaseConfig(env)).availability();
  const mobile = options.platform === "ios" || options.platform === "android";
  const entry = (
    id: IntegrationId,
    category: IntegrationCategory,
    availability: IntegrationAvailability,
    reason: MessageRef | null,
    platforms: readonly Platform[] = ALL,
    direction: "import" | "two_way" = "import",
  ): IntegrationCatalogEntry => ({
    id,
    category,
    availability,
    reason,
    nameKey: `integrations.catalog.${id}.name`,
    descriptionKey: `integrations.catalog.${id}.description`,
    platforms,
    direction,
  });
  return [
    entry("manual", "input", "available", null),
    entry("screenshot_import", "input", "available", null),
    entry("text_import", "input", "available", null),
    entry("pdf_import", "input", "available", null),
    entry("ics_import", "calendar", "available", null),
    entry("google_calendar", "calendar", google.availability, google.reason, ALL, "two_way"),
    entry("outlook_calendar", "calendar", ms.availability, ms.reason, ALL, "two_way"),
    options.platform === undefined || mobile
      ? entry("device_calendar", "calendar", mobile ? "available" : "available", null, ["ios", "android"], "two_way")
      : entry("device_calendar", "calendar", "unavailable", { key: "integrations.device_calendar.mobileOnly" }, ["ios", "android"], "two_way"),
    entry("eklase", "school", eklase.availability, eklase.reason),
    entry("mykoob", "school", "planned", { key: "integrations.mykoob.planned" }),
    entry("google_classroom", "school", "planned", { key: "integrations.google_classroom.planned" }),
    entry("teams_education", "school", "planned", { key: "integrations.teams_education.planned" }),
    entry("moodle", "school", "planned", { key: "integrations.moodle.planned" }),
  ];
}

export interface ProviderDeps {
  fetch?: FetchLike;
  now?: () => Date;
}

export function createCalendarProvider(id: "google" | "microsoft", env: EnvLike, deps: ProviderDeps = {}): CalendarProvider {
  return id === "google"
    ? new GoogleCalendarProvider(loadGoogleCalendarConfig(env), deps)
    : new MicrosoftCalendarProvider(loadMicrosoftCalendarConfig(env), deps);
}

export function createSchoolProvider(id: SchoolProvider["id"], env: EnvLike, deps: ProviderDeps = {}): SchoolProvider {
  return id === "eklase" ? new EklaseProvider(loadEklaseConfig(env), deps) : new PlannedSchoolProvider(id);
}
