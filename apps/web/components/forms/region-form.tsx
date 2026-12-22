"use client";

import { updateProfile, updateUserPreferences } from "@syllo/database";
import { weekdayName } from "@syllo/i18n";
import { useState } from "react";
import { Button, Field, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { DATE_FORMATS } from "@/lib/data/options";
import { useSupabase } from "@/lib/data/supabase-browser";
import { setLocaleAction } from "@/lib/i18n/actions";
import { LOCALES, type Locale } from "@/lib/i18n/core";
import { useLocale, useT } from "@/lib/i18n/client";
import { useSave } from "./use-save";

export function RegionForm() {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const { preferences } = useAppSession();
  const { saving, error, run } = useSave();
  const [lang, setLang] = useState<Locale>(locale);
  const [dateFormat, setDateFormat] = useState(preferences?.date_format ?? "dd.MM.yyyy");
  const [timeFormat, setTimeFormat] = useState<"24h" | "12h">((preferences?.time_format as "24h" | "12h") ?? "24h");
  const [weekStart, setWeekStart] = useState(String(preferences?.week_start ?? 1));

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await updateUserPreferences(db, { date_format: dateFormat, time_format: timeFormat, week_start: Number(weekStart) });
          await updateProfile(db, { locale: lang });
          if (lang !== locale) await setLocaleAction(lang);
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("onboarding.steps.region.language")}>
          <Select value={lang} onValueChange={(v) => setLang(v as Locale)}>
            <SelectTrigger aria-label={t("onboarding.steps.region.language")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOCALES.map((l) => (
                <SelectItem key={l} value={l}>
                  {t(`common.languages.${l}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t("settingsWeb.dateFormat")}>
          <Select value={dateFormat} onValueChange={setDateFormat}>
            <SelectTrigger aria-label={t("settingsWeb.dateFormat")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DATE_FORMATS.map((d) => (
                <SelectItem key={d} value={d}>
                  {d.toLowerCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="space-y-1.5">
          <p className="text-label">{t("onboarding.steps.region.timeFormat")}</p>
          <SegmentedControl<"24h" | "12h">
            aria-label={t("onboarding.steps.region.timeFormat")}
            value={timeFormat}
            onValueChange={setTimeFormat}
            options={[
              { value: "24h", label: "24 h · 14:30" },
              { value: "12h", label: "12 h · 2:30 pm" },
            ]}
          />
        </div>
        <Field label={t("onboarding.steps.region.weekStart")}>
          <Select value={weekStart} onValueChange={setWeekStart}>
            <SelectTrigger aria-label={t("onboarding.steps.region.weekStart")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1, 6, 7].map((d) => (
                <SelectItem key={d} value={String(d)}>
                  <span className="capitalize">{weekdayName(d, locale)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {error ? (
        <p role="alert" className="text-small text-urgent-text">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" loading={saving} loadingText={t("common.states.saving")}>
          {t("common.actions.saveChanges")}
        </Button>
      </div>
    </form>
  );
}
