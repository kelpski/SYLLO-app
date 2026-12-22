"use client";

import { updateUserPreferences } from "@syllo/database";
import { STUDY_TIME_PREFERENCES, TASK_ORDER_PREFERENCES, type StudyTimePreference, type TaskOrderPreference } from "@syllo/types";
import { useState, type ReactNode } from "react";
import { Button, SegmentedControl, SubjectDot, Switch, cn } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { useSave } from "./use-save";

function Question({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-body font-medium">{label}</legend>
      {hint ? <p className="text-caption text-foreground-muted">{hint}</p> : null}
      {children}
    </fieldset>
  );
}

function Chips<T extends string | number>({ options, value, onChange, render, multiple = false }: { options: readonly T[]; value: T[]; onChange: (v: T[]) => void; render: (v: T) => ReactNode; multiple?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button
            key={String(o)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(multiple ? (on ? value.filter((v) => v !== o) : [...value, o]) : [o])}
            className={cn("inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-small font-medium transition-colors", on ? "border-primary bg-primary-soft text-primary-text" : "border-border bg-card hover:bg-hover")}
          >
            {render(o)}
          </button>
        );
      })}
    </div>
  );
}

/** The study-preference questions (user_preferences). Used in onboarding step 6 and settings. */
export function StudyPreferencesForm({ submitLabel, onSaved, secondary }: { submitLabel?: string; onSaved?: () => void; secondary?: ReactNode }) {
  const t = useT();
  const db = useSupabase();
  const { preferences: p } = useAppSession();
  const subjects = useSubjects();
  const { saving, error, run } = useSave();
  const [periods, setPeriods] = useState<StudyTimePreference[]>((p?.preferred_study_periods as StudyTimePreference[]) ?? ["afternoon", "evening"]);
  const [session, setSession] = useState(p?.session_length_minutes ?? 45);
  const [breakLen, setBreakLen] = useState(p?.break_length_minutes ?? 10);
  const [maxDaily, setMaxDaily] = useState(p?.max_daily_study_minutes ?? 180);
  const [order, setOrder] = useState<TaskOrderPreference>((p?.task_order_preference as TaskOrderPreference) ?? "mixed");
  const [hardest, setHardest] = useState<string[]>(p?.hardest_subject_ids ?? []);
  const [lead, setLead] = useState(p?.test_prep_lead_days ?? 5);
  const [weekends, setWeekends] = useState(p?.weekend_available ?? true);
  const [weekendMax, setWeekendMax] = useState(p?.weekend_max_study_minutes ?? 120);
  const [buffer, setBuffer] = useState(p?.buffer_minutes ?? 15);
  const [autoReschedule, setAutoReschedule] = useState(p?.auto_reschedule ?? false);
  const min = (m: number) => t("onboarding.steps.studyPreferences.minutesOption", { minutes: m });

  const save = async () => {
    const ok = await run(() =>
      updateUserPreferences(db, {
        preferred_study_periods: periods.length ? periods : ["flexible"],
        session_length_minutes: session,
        break_length_minutes: breakLen,
        max_daily_study_minutes: maxDaily,
        task_order_preference: order,
        hardest_subject_ids: hardest,
        test_prep_lead_days: lead,
        weekend_available: weekends,
        weekend_max_study_minutes: weekendMax,
        buffer_minutes: buffer,
        auto_reschedule: autoReschedule,
      }),
    );
    if (ok) onSaved?.();
  };

  return (
    <form
      className="grid gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Question label={t("onboarding.steps.studyPreferences.questions.preferredPeriods")}>
        <Chips multiple options={STUDY_TIME_PREFERENCES} value={periods} onChange={setPeriods} render={(v) => t(`onboarding.steps.studyPreferences.periods.${v}`)} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.sessionLength")}>
        <Chips options={[25, 30, 45, 60, 90] as const} value={[session as 25]} onChange={([v]) => setSession(v ?? 45)} render={min} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.breakLength")}>
        <Chips options={[5, 10, 15, 20] as const} value={[breakLen as 5]} onChange={([v]) => setBreakLen(v ?? 10)} render={min} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.maxDaily")}>
        <Chips options={[60, 90, 120, 180, 240] as const} value={[maxDaily as 60]} onChange={([v]) => setMaxDaily(v ?? 180)} render={min} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.taskOrder")}>
        <SegmentedControl<TaskOrderPreference>
          aria-label={t("onboarding.steps.studyPreferences.questions.taskOrder")}
          value={order}
          onValueChange={setOrder}
          options={TASK_ORDER_PREFERENCES.map((o) => ({ value: o, label: t(`onboarding.steps.studyPreferences.taskOrder.${o}`) }))}
        />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.hardestSubjects")}>
        {(subjects.data ?? []).length ? (
          <Chips
            multiple
            options={subjects.data!.map((s) => s.id)}
            value={hardest}
            onChange={setHardest}
            render={(id) => {
              const s = subjects.data!.find((x) => x.id === id)!;
              return (
                <>
                  <SubjectDot color={hexToColorKey(s.color, s.name)} /> {s.name}
                </>
              );
            }}
          />
        ) : (
          <p className="text-small text-foreground-muted">{t("timetable.needSubjects")}</p>
        )}
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.testPrepLead")}>
        <Chips options={[2, 3, 5, 7, 10, 14] as const} value={[lead as 2]} onChange={([v]) => setLead(v ?? 5)} render={(d) => t("onboarding.steps.studyPreferences.testPrepLeadOption", { days: d })} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.weekends")}>
        <label className="flex items-center gap-2 text-small">
          <Switch checked={weekends} onCheckedChange={setWeekends} />
          {weekends ? t("common.actions.yes") : t("common.actions.no")}
        </label>
        {weekends ? (
          <div className="pt-2">
            <p className="mb-2 text-small text-foreground-secondary">{t("onboarding.steps.studyPreferences.questions.weekendMax")}</p>
            <Chips options={[30, 60, 90, 120, 180] as const} value={[weekendMax as 30]} onChange={([v]) => setWeekendMax(v ?? 120)} render={min} />
          </div>
        ) : null}
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.buffer")}>
        <Chips options={[0, 15, 30, 60, 120] as const} value={[buffer as 0]} onChange={([v]) => setBuffer(v ?? 15)} render={min} />
      </Question>
      <Question label={t("onboarding.steps.studyPreferences.questions.autoReschedule")} hint={t("onboarding.steps.studyPreferences.autoRescheduleHint")}>
        <label className="flex items-center gap-2 text-small">
          <Switch checked={autoReschedule} onCheckedChange={setAutoReschedule} />
          {autoReschedule ? t("common.states.on") : t("common.states.off")}
        </label>
      </Question>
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
