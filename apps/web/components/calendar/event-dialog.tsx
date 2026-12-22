"use client";

import {
  createCalendarEvent,
  createRecurringEvent,
  deleteRecurringEvent,
  getCalendarEvent,
  softDeleteCalendarEvent,
  updateCalendarEvent,
  updateRecurringEvent,
  type CalendarEventRow,
  type RecurringEventRow,
} from "@syllo/database";
import { EVENT_TYPES, type EventType } from "@syllo/types";
import {
  Button,
  ConfirmDialog,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SubjectDot,
  Switch,
  Textarea,
  TimeInput,
  useToast,
} from "@syllo/ui";
import { Trash2 } from "lucide-react";
import { useQuery } from "@/lib/data/queries";
import { useState } from "react";
import { useRegion } from "@/components/app-session";
import { buildWeeklyRRule, parseRRule } from "@/lib/calendar/rrule";
import { errorKey, useInvalidate, useRecurringEvents, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { isoWeekday, localIsoDate, localTime, minutesToTime, timeToMinutes, zonedTimeToInstant, type IsoDate } from "@/lib/time";

const NONE = "__none__";
const MANUAL_TYPES = EVENT_TYPES.filter((e) => e !== "school_lesson" && e !== "homework_session" && e !== "deadline");
type Repeat = "never" | "daily" | "weekdays" | "weekly" | "biweekly";

function repeatFromRule(rule: string | null | undefined): Repeat {
  const p = rule ? parseRRule(rule) : null;
  if (!p) return "never";
  if (p.freq === "DAILY") return "daily";
  if (p.freq === "WEEKLY" && p.byDay?.length === 5 && [1, 2, 3, 4, 5].every((d) => p.byDay!.includes(d))) return "weekdays";
  if (p.freq === "WEEKLY") return p.interval === 2 ? "biweekly" : "weekly";
  return "never";
}

function ruleFor(repeat: Repeat, date: IsoDate): string | null {
  switch (repeat) {
    case "never":
      return null;
    case "daily":
      return "FREQ=DAILY";
    case "weekdays":
      return buildWeeklyRRule([1, 2, 3, 4, 5]);
    case "weekly":
      return buildWeeklyRRule([isoWeekday(date)]);
    case "biweekly":
      return buildWeeklyRRule([isoWeekday(date)], 2);
  }
}

export type EventTarget =
  | { mode: "create"; date: IsoDate; startMinutes?: number; durationMinutes?: number }
  | { mode: "event"; id: string }
  | { mode: "recurring"; id: string; occurrenceDate: IsoDate };

interface EventFormInitial {
  existing: CalendarEventRow | RecurringEventRow | null;
  title: string;
  type: EventType;
  allDay: boolean;
  date: IsoDate;
  endDate: IsoDate;
  start: string;
  end: string;
  location: string;
  subjectId: string;
  repeat: Repeat;
  flexible: boolean;
  protectedTime: boolean;
  description: string;
}

function initialFor(target: EventTarget, timeZone: string, event: CalendarEventRow | undefined, series: RecurringEventRow | undefined): EventFormInitial | null {
  const blank = { existing: null, title: "", type: "personal_appointment" as EventType, location: "", subjectId: NONE, repeat: "never" as Repeat, flexible: false, protectedTime: false, description: "", allDay: false };
  if (target.mode === "create") {
    const s = target.startMinutes ?? 16 * 60;
    return { ...blank, date: target.date, endDate: target.date, start: minutesToTime(s), end: minutesToTime(Math.min(s + (target.durationMinutes ?? 60), 23 * 60 + 59)) };
  }
  if (target.mode === "recurring") {
    if (!series) return null;
    return {
      existing: series,
      title: series.title,
      type: series.event_type as EventType,
      allDay: false,
      date: target.occurrenceDate,
      endDate: target.occurrenceDate,
      start: series.start_time.slice(0, 5),
      end: minutesToTime(timeToMinutes(series.start_time) + series.duration_minutes),
      location: series.location ?? "",
      subjectId: series.subject_id ?? NONE,
      repeat: repeatFromRule(series.rrule),
      flexible: !series.is_fixed,
      protectedTime: series.is_protected,
      description: series.description ?? "",
    };
  }
  if (!event) return null;
  const s = event.starts_at ? new Date(event.starts_at) : null;
  const e = event.ends_at ? new Date(event.ends_at) : null;
  return {
    existing: event,
    title: event.title,
    type: event.event_type as EventType,
    allDay: event.all_day,
    date: event.all_day ? (event.start_date ?? "") : s ? localIsoDate(s, timeZone) : "",
    endDate: event.all_day ? (event.end_date ?? "") : s ? localIsoDate(s, timeZone) : "",
    start: s ? localTime(s, timeZone) : "16:00",
    end: e ? localTime(e, timeZone) : "17:00",
    location: event.location ?? "",
    subjectId: event.subject_id ?? NONE,
    repeat: "never",
    flexible: !event.is_fixed,
    protectedTime: event.is_protected,
    description: event.description ?? "",
  };
}

export function EventDialog({ target, onOpenChange }: { target: EventTarget | null; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  const db = useSupabase();
  const { timeZone } = useRegion();
  const recurring = useRecurringEvents();
  const eventId = target?.mode === "event" ? target.id : null;
  const event = useQuery({ queryKey: ["calendar-event", eventId], queryFn: () => getCalendarEvent(db, eventId!), enabled: Boolean(eventId) });
  const initial = target ? initialFor(target, timeZone, event.data, target.mode === "recurring" ? recurring.data?.find((r) => r.id === target.id) : undefined) : null;
  const key = target ? (target.mode === "create" ? `new-${target.date}-${target.startMinutes ?? ""}` : `${target.mode}-${target.id}`) : "none";
  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent size="lg" closeLabel={t("common.actions.close")}>
        {target && initial ? (
          <EventFormBody key={key} target={target} initial={initial} onOpenChange={onOpenChange} />
        ) : (
          <div className="space-y-3 py-6" aria-busy>
            <DialogTitle className="sr-only">{t("calendar.actions.editEvent")}</DialogTitle>
            <div className="h-6 w-1/2 animate-pulse rounded bg-background-secondary" />
            <div className="h-40 animate-pulse rounded bg-background-secondary" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EventFormBody({ target, initial, onOpenChange }: { target: EventTarget; initial: EventFormInitial; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const { timeZone } = useRegion();
  const subjects = useSubjects();
  const existing = initial.existing;
  const [title, setTitle] = useState(initial.title);
  const [type, setType] = useState<EventType>(initial.type);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [date, setDate] = useState<IsoDate>(initial.date);
  const [endDate, setEndDate] = useState<IsoDate>(initial.endDate);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [location, setLocation] = useState(initial.location);
  const [subjectId, setSubjectId] = useState(initial.subjectId);
  const [repeat, setRepeat] = useState<Repeat>(initial.repeat);
  const [flexible, setFlexible] = useState(initial.flexible);
  const [protectedTime, setProtectedTime] = useState(initial.protectedTime);
  const [description, setDescription] = useState(initial.description);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const readOnly = existing && "owner" in existing && existing.owner === "external";

  const save = async () => {
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = t("errors.invalid.required");
    if (!date) e.date = t("errors.invalid.invalidDate");
    if (allDay && endDate && endDate < date) e.endDate = t("errors.invalid.endBeforeStart");
    if (!allDay && timeToMinutes(end) <= timeToMinutes(start)) e.end = t("errors.invalid.endBeforeStart");
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    setFormError(null);
    const common = {
      title: title.trim().slice(0, 300),
      event_type: type,
      location: location.trim().slice(0, 200) || null,
      subject_id: subjectId === NONE ? null : subjectId,
      description: description.trim() || null,
      is_fixed: !flexible,
      is_protected: protectedTime,
      timezone: timeZone,
    };
    try {
      const rule = allDay ? null : ruleFor(repeat, date);
      if (target.mode === "recurring" && existing) {
        // Editing the series (all occurrences).
        await updateRecurringEvent(db, existing.id, {
          ...common,
          start_time: start,
          duration_minutes: timeToMinutes(end) - timeToMinutes(start),
          ...(rule ? { rrule: rule } : {}),
        });
      } else if (rule && !existing) {
        await createRecurringEvent(db, { ...common, rrule: rule, starts_on: date, start_time: start, duration_minutes: timeToMinutes(end) - timeToMinutes(start) });
      } else {
        const timing = allDay
          ? { all_day: true, start_date: date, end_date: endDate || date, starts_at: null, ends_at: null }
          : { all_day: false, start_date: null, end_date: null, starts_at: zonedTimeToInstant(date, start, timeZone).toISOString(), ends_at: zonedTimeToInstant(date, end, timeZone).toISOString() };
        if (existing) await updateCalendarEvent(db, existing.id, { ...common, ...timing });
        else await createCalendarEvent(db, { ...common, ...timing });
      }
      await invalidate("calendar", "recurring");
      toast({ title: t(existing ? "cal.toasts.updated" : "cal.toasts.created"), variant: "success" });
      onOpenChange(false);
    } catch (err) {
      setFormError(t(errorKey(err)));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (scope: "one" | "all") => {
    if (!existing || !target) return;
    try {
      if (target.mode === "recurring") {
        const r = existing as RecurringEventRow;
        if (scope === "all") await deleteRecurringEvent(db, r.id);
        else await updateRecurringEvent(db, r.id, { excluded_dates: [...new Set([...r.excluded_dates, target.occurrenceDate])] });
      } else await softDeleteCalendarEvent(db, existing.id);
      await invalidate("calendar", "recurring");
      toast({ title: t("cal.toasts.deleted") });
      onOpenChange(false);
    } catch (err) {
      toast({ title: t(errorKey(err)), variant: "error" });
    }
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>{existing ? t("calendar.actions.editEvent") : t("calendar.actions.addEvent")}</DialogTitle>
          <DialogDescription>{readOnly ? t("cal.externalReadOnly") : target.mode === "recurring" ? t("cal.seriesNote") : t("cal.formDescription")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!readOnly) void save();
          }}
        >
          <fieldset disabled={Boolean(readOnly)} className="grid gap-4">
            <Field label={t("calendar.fields.title")} error={errors.title} required>
              <Input autoFocus value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("calendar.fields.type")}>
                <Select value={type} onValueChange={(v) => setType(v as EventType)}>
                  <SelectTrigger aria-label={t("calendar.fields.type")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MANUAL_TYPES.map((et) => (
                      <SelectItem key={et} value={et}>
                        {t(`calendar.eventTypes.${et}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={t("tasks.fields.subject")}>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger aria-label={t("tasks.fields.subject")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("tasks.fields.noSubject")}</SelectItem>
                    {(subjects.data ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        <span className="flex items-center gap-2">
                          <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {target.mode !== "recurring" ? (
              <label className="flex items-center gap-2 text-small">
                <Switch checked={allDay} onCheckedChange={setAllDay} />
                {t("calendar.fields.allDay")}
              </label>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={allDay ? t("cal.startDate") : t("cal.date")} error={errors.date}>
                <DateInput value={date} disabled={target.mode === "recurring"} onValueChange={(v) => { setDate(v); if (!endDate || endDate < v) setEndDate(v); }} />
              </Field>
              {allDay ? (
                <Field label={t("cal.endDate")} error={errors.endDate}>
                  <DateInput value={endDate} min={date} onValueChange={setEndDate} />
                </Field>
              ) : (
                <>
                  <Field label={t("calendar.fields.start")}>
                    <TimeInput value={start} onValueChange={(v) => { const d = timeToMinutes(end) - timeToMinutes(start); setStart(v); setEnd(minutesToTime(Math.min(timeToMinutes(v) + Math.max(d, 15), 23 * 60 + 59))); }} />
                  </Field>
                  <Field label={t("calendar.fields.end")} error={errors.end}>
                    <TimeInput value={end} onValueChange={setEnd} />
                  </Field>
                </>
              )}
            </div>
            {!allDay ? (
              <Field label={t("calendar.fields.repeat")} hint={target.mode === "event" ? t("cal.repeatOnlyNew") : undefined}>
                <Select value={repeat} onValueChange={(v) => setRepeat(v as Repeat)} disabled={target.mode === "event"}>
                  <SelectTrigger aria-label={t("calendar.fields.repeat")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["never", "daily", "weekdays", "weekly", "biweekly"] as const).map((r) => (
                      <SelectItem key={r} value={r}>
                        {t(`calendar.repeat.${r}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field label={t("calendar.fields.location")} hint={t("common.states.optional")}>
              <Input value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-start gap-2 text-small">
                <Switch checked={flexible} onCheckedChange={setFlexible} />
                <span>
                  {t("cal.flexible")}
                  <span className="block text-caption text-foreground-muted">{t("cal.flexibleHint")}</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-small">
                <Switch checked={protectedTime} onCheckedChange={setProtectedTime} />
                <span>
                  {t("cal.protected")}
                  <span className="block text-caption text-foreground-muted">{t("cal.protectedHint")}</span>
                </span>
              </label>
            </div>
            <Field label={t("calendar.fields.notes")} hint={t("common.states.optional")}>
              <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          </fieldset>
          {formError ? (
            <p role="alert" className="text-small text-urgent-text">
              {formError}
            </p>
          ) : null}
          <DialogFooter className="sm:justify-between">
            {existing && !readOnly ? (
              <Button variant="ghost" className="text-urgent-text" leadingIcon={<Trash2 />} onClick={() => setConfirmDelete(true)}>
                {t("calendar.actions.deleteEvent")}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                {t("common.actions.cancel")}
              </Button>
              {!readOnly ? (
                <Button type="submit" loading={saving} loadingText={t("common.states.saving")}>
                  {existing ? t("common.actions.saveChanges") : t("calendar.actions.addEvent")}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </form>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("calendar.actions.deleteEvent")}
        description={target.mode === "recurring" ? t("cal.deleteSeriesBody") : t("cal.deleteBody", { title })}
        confirmLabel={target.mode === "recurring" ? t("calendar.actions.editThis") : t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={() => remove("one")}
      >
        {target.mode === "recurring" ? (
          <Button variant="destructive" onClick={() => { setConfirmDelete(false); void remove("all"); }}>
            {t("calendar.actions.editAll")}
          </Button>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

