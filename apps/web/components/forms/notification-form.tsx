"use client";

import { updateNotificationPreference, updateUserPreferences, type NotificationPreferenceRow } from "@syllo/database";
import { NOTIFICATION_CATEGORIES, type NotificationCategory } from "@syllo/types";
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Skeleton, Switch, TimeInput } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { useInvalidate, useNotificationPrefs } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { useSave } from "./use-save";

/** The seven headline options map onto the twelve granular categories. */
const MAIN: { key: string; categories: NotificationCategory[] }[] = [
  { key: "morningBriefing", categories: ["morning_briefing"] },
  { key: "deadlines", categories: ["homework_deadline"] },
  { key: "assessments", categories: ["assessment_reminder", "preparation_recommendation"] },
  { key: "studySessions", categories: ["study_session_reminder", "missed_study_session"] },
  { key: "lessons", categories: ["upcoming_lesson"] },
  { key: "eveningSummary", categories: ["evening_summary"] },
  { key: "weeklyReport", categories: ["weekly_report"] },
];

interface NotificationFormProps {
  submitLabel?: string;
  onSaved?: () => void;
  secondary?: ReactNode;
}

export function NotificationForm(props: NotificationFormProps) {
  const prefs = useNotificationPrefs();
  if (prefs.isPending) return <Skeleton className="h-64" />;
  return <NotificationFormBody {...props} rows={prefs.data ?? []} />;
}

function NotificationFormBody({ submitLabel, onSaved, secondary, rows }: NotificationFormProps & { rows: NotificationPreferenceRow[] }) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { preferences } = useAppSession();
  const { saving, error, run } = useSave();
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map((p) => [p.category, p.enabled])));
  const [showAll, setShowAll] = useState(false);
  const [quiet, setQuiet] = useState(preferences?.quiet_hours_enabled ?? true);
  const [quietStart, setQuietStart] = useState(preferences?.quiet_hours_start?.slice(0, 5) ?? "22:00");
  const [quietEnd, setQuietEnd] = useState(preferences?.quiet_hours_end?.slice(0, 5) ?? "07:00");

  const isOn = (c: NotificationCategory) => enabled[c] ?? true;
  const setMany = (cats: NotificationCategory[], on: boolean) => setEnabled((e) => ({ ...e, ...Object.fromEntries(cats.map((c) => [c, on])) }));

  const save = async () => {
    const ok = await run(async () => {
      const existing = new Set(rows.map((p) => p.category));
      const changes = NOTIFICATION_CATEGORIES.filter((c) => existing.has(c) && (rows.find((p) => p.category === c)?.enabled ?? true) !== isOn(c));
      await Promise.all(changes.map((c) => updateNotificationPreference(db, c, { enabled: isOn(c) })));
      const missing = NOTIFICATION_CATEGORIES.filter((c) => !existing.has(c));
      if (missing.length) {
        const { error: insertError } = await db.from("notification_preferences").insert(missing.map((c) => ({ category: c, enabled: isOn(c) })));
        if (insertError) throw insertError;
      }
      await updateUserPreferences(db, { quiet_hours_enabled: quiet, quiet_hours_start: quietStart, quiet_hours_end: quietEnd });
      await invalidate("notification-prefs");
    });
    if (ok) onSaved?.();
  };

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <ul className="divide-y divide-border rounded-[14px] border border-border">
        {MAIN.map((m) => {
          const on = m.categories.every(isOn);
          return (
            <li key={m.key} className="flex items-center justify-between gap-4 px-4 py-3">
              <span>
                <span className="block text-body font-medium">{t(`onboarding.steps.notifications.options.${m.key}`)}</span>
                <span className="block text-caption text-foreground-muted">{t(`onboarding.steps.notifications.options.${m.key}Hint`)}</span>
              </span>
              <Switch checked={on} onCheckedChange={(c) => setMany(m.categories, c)} aria-label={t(`onboarding.steps.notifications.options.${m.key}`)} />
            </li>
          );
        })}
      </ul>
      <Button variant="link" size="sm" className="justify-start" trailingIcon={<ChevronDown />} onClick={() => setShowAll((s) => !s)} aria-expanded={showAll}>
        {t("notificationsWeb.allCategories")}
      </Button>
      {showAll ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {NOTIFICATION_CATEGORIES.map((c) => (
            <li key={c} className="flex items-center justify-between gap-3 rounded-[12px] border border-border px-3 py-2">
              <span className="text-small">{t(`notifications.categories.${c}`)}</span>
              <Switch checked={isOn(c)} onCheckedChange={(on) => setMany([c], on)} aria-label={t(`notifications.categories.${c}`)} />
            </li>
          ))}
        </ul>
      ) : null}
      <div className="space-y-3 rounded-[14px] border border-border p-4">
        <label className="flex items-center justify-between gap-3">
          <span className="text-body font-medium">{t("onboarding.steps.notifications.quietHours")}</span>
          <Switch checked={quiet} onCheckedChange={setQuiet} />
        </label>
        {quiet ? (
          <div className="flex flex-wrap items-center gap-3 text-small">
            <TimeInput className="w-32" aria-label={t("calendar.fields.start")} value={quietStart} onValueChange={setQuietStart} />
            <span>–</span>
            <TimeInput className="w-32" aria-label={t("calendar.fields.end")} value={quietEnd} onValueChange={setQuietEnd} />
          </div>
        ) : null}
        <p className="text-caption text-foreground-muted">{t("notificationsWeb.delivery")}</p>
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
