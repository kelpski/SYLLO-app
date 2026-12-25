/**
 * Device calendar (expo-calendar, legacy async API): with permission, events from the
 * calendars the student picks are copied as busy time (`calendar_events`, owner `external`,
 * deduplicated by `external_event_id`) so Werloo never plans study over them.
 */
import { createCalendarEvent, type SylloClient } from "@syllo/database";
import * as Calendar from "expo-calendar/legacy";
import { Platform } from "react-native";

export async function calendarPermission(request: boolean): Promise<"granted" | "denied" | "undetermined" | "unavailable"> {
  if (Platform.OS === "web") return "unavailable";
  const r = request ? await Calendar.requestCalendarPermissionsAsync() : await Calendar.getCalendarPermissionsAsync();
  return r.granted ? "granted" : r.canAskAgain ? "undetermined" : "denied";
}

export async function listDeviceCalendars() {
  const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  return cals.map((c) => ({ id: c.id, title: c.title, color: c.color ?? null, source: c.source?.name ?? null }));
}

export async function importDeviceEvents(db: SylloClient, calendarIds: string[], timeZone: string, days = 28): Promise<number> {
  if (!calendarIds.length) return 0;
  const from = new Date();
  const to = new Date(Date.now() + days * 86_400_000);
  const events = await Calendar.getEventsAsync(calendarIds, from, to);
  const { data: existing, error } = await db.from("calendar_events").select("external_event_id").eq("owner", "external").not("external_event_id", "is", null);
  if (error) throw error;
  const have = new Set((existing ?? []).map((e) => e.external_event_id));
  let created = 0;
  for (const e of events) {
    const key = `${e.id}:${new Date(e.startDate).toISOString()}`;
    if (have.has(key) || e.allDay) continue;
    await createCalendarEvent(db, {
      title: (e.title || "—").slice(0, 300),
      event_type: "personal_appointment",
      starts_at: new Date(e.startDate).toISOString(),
      ends_at: new Date(e.endDate).toISOString(),
      all_day: false,
      timezone: timeZone,
      owner: "external",
      external_event_id: key,
      external_calendar_id: e.calendarId,
      is_fixed: true,
      location: e.location ?? null,
    });
    created++;
  }
  return created;
}
