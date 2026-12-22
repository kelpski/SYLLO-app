"use client";

import { updateUserPreferences, unwrap, assertOk } from "@syllo/database";
import { weekdayName } from "@syllo/i18n";
import { useState, type ReactNode } from "react";
import { Button, Field, TimeInput, cn } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { useAvailabilityRules, useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale, useT } from "@/lib/i18n/client";
import { useSave } from "./use-save";

/** Sleep window (availability_rules kind "sleep" for every weekday), latest finish and free days. */
export function AvailabilityForm({ submitLabel, onSaved, secondary }: { submitLabel?: string; onSaved?: () => void; secondary?: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { preferences } = useAppSession();
  const rules = useAvailabilityRules();
  const { saving, error, run } = useSave();
  const sleep = (rules.data ?? []).find((r) => r.kind === "sleep");
  const [bedtime, setBedtime] = useState<string | null>(null);
  const [wake, setWake] = useState<string | null>(null);
  const [latest, setLatest] = useState(preferences?.latest_finish_time?.slice(0, 5) ?? "21:30");
  const [freeDays, setFreeDays] = useState<number[]>(preferences?.free_days ?? []);
  const bed = bedtime ?? sleep?.start_time.slice(0, 5) ?? "22:30";
  const up = wake ?? sleep?.end_time.slice(0, 5) ?? "07:00";

  const save = async () => {
    const ok = await run(async () => {
      assertOk(await db.from("availability_rules").delete().eq("kind", "sleep"), "availability.clearSleep");
      unwrap(
        await db
          .from("availability_rules")
          .insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ kind: "sleep" as const, weekday, start_time: bed, end_time: up, label: "sleep" })))
          .select("id"),
        "availability.sleep",
      );
      await updateUserPreferences(db, { latest_finish_time: latest, free_days: freeDays });
      await invalidate("availability");
    });
    if (ok) onSaved?.();
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t("onboarding.steps.availability.sleep")}>
          <TimeInput value={bed} onValueChange={setBedtime} />
        </Field>
        <Field label={t("availability.wake")}>
          <TimeInput value={up} onValueChange={setWake} />
        </Field>
        <Field label={t("onboarding.steps.availability.latestFinish")} hint={t("onboarding.steps.availability.latestFinishHint")}>
          <TimeInput value={latest} onValueChange={setLatest} />
        </Field>
      </div>
      <div className="space-y-2">
        <p className="text-label">{t("onboarding.steps.availability.freeDays")}</p>
        <div role="group" aria-label={t("onboarding.steps.availability.freeDays")} className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={freeDays.includes(d)}
              onClick={() => setFreeDays((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d].sort()))}
              className={cn("h-9 min-w-12 rounded-[10px] border px-2 text-small font-medium capitalize", freeDays.includes(d) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-hover")}
            >
              {weekdayName(d, locale, "short")}
            </button>
          ))}
        </div>
        <p className="text-caption text-foreground-muted">{t("onboarding.steps.availability.freeDaysHint")}</p>
      </div>
      {error ? (
        <p role="alert" className="text-small text-urgent-text">
          {error}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        {secondary ?? <span />}
        <Button type="submit" loading={saving} loadingText={t("common.states.saving")}>
          {submitLabel ?? t("common.actions.saveChanges")}
        </Button>
      </div>
    </form>
  );
}
