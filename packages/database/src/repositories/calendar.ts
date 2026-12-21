import type {
  CalendarEventInsert,
  CalendarEventRow,
  CalendarEventUpdate,
  RecurringEventInsert,
  RecurringEventRow,
  RecurringEventUpdate,
  SylloClient,
} from "../client";
import { assertOk, unwrap } from "../errors";
import { instantRangeToLocalDates } from "../views";

export interface EventRange {
  /** Inclusive start instant. */
  from: Date;
  /** Exclusive end instant. */
  to: Date;
  /** Student timezone used to pick all-day events on the touched dates. */
  timeZone: string;
  includeCancelled?: boolean;
}

/**
 * Concrete events overlapping [from, to): timed events by instant overlap plus
 * all-day events on the local dates touched by the range. Recurring series are
 * returned separately by listRecurringEvents() and expanded client-side.
 */
export async function listCalendarEvents(client: SylloClient, range: EventRange): Promise<CalendarEventRow[]> {
  const { fromDate, toDate } = instantRangeToLocalDates(range.from, range.to, range.timeZone);
  let timed = client
    .from("calendar_events")
    .select("*")
    .is("deleted_at", null)
    .eq("all_day", false)
    .lt("starts_at", range.to.toISOString())
    .gt("ends_at", range.from.toISOString());
  let allDay = client
    .from("calendar_events")
    .select("*")
    .is("deleted_at", null)
    .eq("all_day", true)
    .lte("start_date", toDate)
    .gte("end_date", fromDate);
  if (!range.includeCancelled) {
    timed = timed.eq("is_cancelled", false);
    allDay = allDay.eq("is_cancelled", false);
  }
  const [timedResult, allDayResult] = await Promise.all([
    timed.order("starts_at", { ascending: true }),
    allDay.order("start_date", { ascending: true }),
  ]);
  return [...unwrap(allDayResult, "calendar.list:allDay"), ...unwrap(timedResult, "calendar.list:timed")];
}

/** Occurrence overrides/cancellations of recurring series, including cancelled ones. */
export async function listRecurrenceOverrides(client: SylloClient, range: { from: Date; to: Date }): Promise<CalendarEventRow[]> {
  return unwrap(
    await client
      .from("calendar_events")
      .select("*")
      .is("deleted_at", null)
      .not("recurring_event_id", "is", null)
      .gte("recurrence_id", range.from.toISOString())
      .lt("recurrence_id", range.to.toISOString()),
    "calendar.overrides",
  );
}

export async function getCalendarEvent(client: SylloClient, id: string): Promise<CalendarEventRow> {
  return unwrap(await client.from("calendar_events").select("*").eq("id", id).single(), "calendar.get");
}

export async function createCalendarEvent(client: SylloClient, input: CalendarEventInsert): Promise<CalendarEventRow> {
  return unwrap(await client.from("calendar_events").insert(input).select("*").single(), "calendar.create");
}

export async function updateCalendarEvent(client: SylloClient, id: string, patch: CalendarEventUpdate): Promise<CalendarEventRow> {
  return unwrap(await client.from("calendar_events").update(patch).eq("id", id).select("*").single(), "calendar.update");
}

export function softDeleteCalendarEvent(client: SylloClient, id: string): Promise<CalendarEventRow> {
  return updateCalendarEvent(client, id, { deleted_at: new Date().toISOString() });
}

export async function listRecurringEvents(client: SylloClient): Promise<RecurringEventRow[]> {
  return unwrap(
    await client.from("recurring_events").select("*").order("start_time", { ascending: true }),
    "recurring.list",
  );
}

export async function createRecurringEvent(client: SylloClient, input: RecurringEventInsert): Promise<RecurringEventRow> {
  return unwrap(await client.from("recurring_events").insert(input).select("*").single(), "recurring.create");
}

export async function updateRecurringEvent(client: SylloClient, id: string, patch: RecurringEventUpdate): Promise<RecurringEventRow> {
  return unwrap(await client.from("recurring_events").update(patch).eq("id", id).select("*").single(), "recurring.update");
}

export async function deleteRecurringEvent(client: SylloClient, id: string): Promise<void> {
  assertOk(await client.from("recurring_events").delete().eq("id", id), "recurring.delete");
}
