import "server-only";

/**
 * Honest availability of external integrations, from server configuration only.
 * TODO(stage2B): read from @syllo/integrations registry (IntegrationAvailability).
 */
export type Availability = "available" | "requires_configuration" | "planned" | "unavailable";

export interface IntegrationStatus {
  id: "eklase" | "google_calendar" | "outlook" | "ics" | "google_classroom" | "mykoob";
  availability: Availability;
}

export function integrationStatuses(): IntegrationStatus[] {
  const eklaseEnabled = process.env.EKLASE_INTEGRATION_ENABLED === "true";
  const eklaseConfigured = Boolean(process.env.EKLASE_CLIENT_ID && process.env.EKLASE_CLIENT_SECRET);
  return [
    { id: "eklase", availability: !eklaseEnabled ? "unavailable" : eklaseConfigured ? "planned" : "requires_configuration" },
    { id: "google_calendar", availability: process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET ? "planned" : "requires_configuration" },
    { id: "outlook", availability: process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET ? "planned" : "requires_configuration" },
    { id: "ics", availability: "planned" },
    { id: "google_classroom", availability: "planned" },
    { id: "mykoob", availability: "planned" },
  ];
}
