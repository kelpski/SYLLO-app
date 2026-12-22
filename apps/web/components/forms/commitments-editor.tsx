"use client";

import { createRecurringEvent, deleteRecurringEvent } from "@syllo/database";
import type { EventType } from "@syllo/types";
import { weekdayName } from "@syllo/i18n";
import { Plus, Repeat, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Card, Field, IconButton, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, TimeInput, cn, useToast } from "@syllo/ui";
import { useRegion } from "@/components/app-session";
import { buildWeeklyRRule, parseRRule } from "@/lib/calendar/rrule";
import { errorKey, useInvalidate, useRecurringEvents } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n/client";
import { localIsoDate, minutesToTime, timeToMinutes, zonedTimeToInstant } from "@/lib/time";

export const COMMITMENT_TYPES = { sports: "sports_training", music: "personal_appointment", work: "work", tutoring: "personal_appointment", travel: "travel", other: "custom" } as const satisfies Record<string, EventType>;
type CommitmentKind = keyof typeof COMMITMENT_TYPES;

/** Regular weekly commitments outside school (recurring_events with a weekly RRULE). */
export function CommitmentsEditor() {
  const t = useT();
  const f = useFormat();
  const locale = useLocale();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const { timeZone } = useRegion();
  const series = useRecurringEvents();
  const [kind, setKind] = useState<CommitmentKind>("sports");
  const [title, setTitle] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [start, setStart] = useState("17:00");
  const [end, setEnd] = useState("18:30");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = async () => {
    if (!days.length) return setError(t("commitments.pickDays"));
    if (timeToMinutes(end) <= timeToMinutes(start)) return setError(t("errors.invalid.endBeforeStart"));
    setSaving(true);
    setError(null);
    try {
      await createRecurringEvent(db, {
        title: (title.trim() || t(`onboarding.steps.availability.commitmentTypes.${kind}`)).slice(0, 300),
        event_type: COMMITMENT_TYPES[kind],
        rrule: buildWeeklyRRule(days),
        starts_on: localIsoDate(new Date(), timeZone),
        start_time: start,
        duration_minutes: timeToMinutes(end) - timeToMinutes(start),
        timezone: timeZone,
        is_fixed: true,
        is_protected: kind !== "other",
      });
      await invalidate("recurring", "calendar");
      setTitle("");
      setDays([]);
      toast({ title: t("commitments.added"), variant: "success" });
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {series.isPending ? (
        <Skeleton className="h-16" />
      ) : (series.data ?? []).length ? (
        <ul className="space-y-2">
          {series.data!.map((s) => {
            const rule = parseRRule(s.rrule);
            const sampleStart = zonedTimeToInstant(s.starts_on, s.start_time, s.timezone);
            return (
              <li key={s.id} className="flex items-center gap-3 rounded-[12px] border border-border px-3 py-2">
                <Repeat aria-hidden className="size-4 text-foreground-muted" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium">{s.title}</p>
                  <p className="text-caption text-foreground-muted">
                    {(rule?.byDay ?? []).map((d) => weekdayName(d, locale, "short")).join(", ")} · {f.time(sampleStart)}–{minutesToTime(timeToMinutes(s.start_time) + s.duration_minutes)}
                  </p>
                </div>
                <IconButton
                  size="sm"
                  label={t("common.actions.remove")}
                  onClick={async () => {
                    try {
                      await deleteRecurringEvent(db, s.id);
                    } catch (e) {
                      toast({ title: t(errorKey(e)), variant: "error" });
                    }
                    await invalidate("recurring", "calendar");
                  }}
                >
                  <Trash2 />
                </IconButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-small text-foreground-muted">{t("commitments.none")}</p>
      )}

      <Card variant="muted" padding="md" className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("calendar.fields.type")}>
            <Select value={kind} onValueChange={(v) => setKind(v as CommitmentKind)}>
              <SelectTrigger aria-label={t("calendar.fields.type")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(COMMITMENT_TYPES) as CommitmentKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {t(`onboarding.steps.availability.commitmentTypes.${k}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("calendar.fields.title")} hint={t("common.states.optional")}>
            <Input value={title} maxLength={300} placeholder={t(`onboarding.steps.availability.commitmentTypes.${kind}`)} onChange={(e) => setTitle(e.target.value)} />
          </Field>
        </div>
        <div role="group" aria-label={t("commitments.days")} className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days.includes(d)}
              onClick={() => setDays((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]))}
              className={cn("h-9 min-w-12 rounded-[10px] border px-2 text-small font-medium capitalize transition-colors", days.includes(d) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-hover")}
            >
              {weekdayName(d, locale, "short")}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("calendar.fields.start")} className="w-32">
            <TimeInput value={start} onValueChange={setStart} />
          </Field>
          <Field label={t("calendar.fields.end")} className="w-32">
            <TimeInput value={end} onValueChange={setEnd} />
          </Field>
          <Button leadingIcon={<Plus />} loading={saving} onClick={() => void add()}>
            {t("onboarding.steps.availability.addCommitment")}
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-small text-urgent-text">
            {error}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
