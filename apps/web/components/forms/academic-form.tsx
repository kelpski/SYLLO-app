"use client";

import { updateProfile, unwrap, assertOk, type AcademicTermRow } from "@syllo/database";
import { GRADING_SYSTEMS, type GradingSystem } from "@syllo/types";
import { Plus, Target, X } from "lucide-react";
import { useQuery } from "@/lib/data/queries";
import { useState, type ReactNode } from "react";
import { Button, DateInput, Field, IconButton, Input, Skeleton, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@syllo/ui";
import { useAppSession, useRegion } from "@/components/app-session";
import { defaultSchoolYear } from "@/lib/data/options";
import { qk, useAcademicTerms, useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { localIsoDate } from "@/lib/time";
import { useSave } from "./use-save";

/** Current academic term, grading system and optional goals (academic_terms, profiles, academic_goals). */
interface AcademicFormProps {
  submitLabel?: string;
  onSaved?: () => void;
  secondary?: ReactNode;
  showGoals?: boolean;
}

export function AcademicForm(props: AcademicFormProps) {
  const terms = useAcademicTerms();
  if (terms.isPending) return <Skeleton className="h-40" />;
  const current = (terms.data ?? []).find((x) => x.is_current) ?? terms.data?.[0];
  return <AcademicFormBody key={current?.id ?? "new"} current={current} {...props} />;
}

function AcademicFormBody({ submitLabel, onSaved, secondary, showGoals = true, current }: AcademicFormProps & { current: AcademicTermRow | undefined }) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { profile } = useAppSession();
  const { timeZone } = useRegion();
  const goals = useQuery({
    queryKey: qk.goals(),
    queryFn: async () => unwrap(await db.from("academic_goals").select("*").eq("status", "active").order("created_at"), "goals.list"),
  });
  const { saving, error, run } = useSave();
  const [fallback] = useState(() => defaultSchoolYear(localIsoDate(new Date(), timeZone)));
  const [name, setName] = useState(current?.name ?? fallback.name);
  const [startsOn, setStartsOn] = useState(current?.starts_on ?? fallback.starts_on);
  const [endsOn, setEndsOn] = useState(current?.ends_on ?? fallback.ends_on);
  const [grading, setGrading] = useState<GradingSystem>((profile.grading_system as GradingSystem) ?? "lv_10");
  const [newGoal, setNewGoal] = useState("");
  const [rangeError, setRangeError] = useState<string | null>(null);

  const save = async () => {
    if (endsOn < startsOn) return setRangeError(t("errors.invalid.endBeforeStart"));
    setRangeError(null);
    const ok = await run(async () => {
      const values = { name: name.trim().slice(0, 80) || fallback.name, starts_on: startsOn, ends_on: endsOn, is_current: true };
      if (current) assertOk(await db.from("academic_terms").update(values).eq("id", current.id), "terms.update");
      else assertOk(await db.from("academic_terms").insert(values), "terms.create");
      await updateProfile(db, { grading_system: grading });
      await invalidate("terms");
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
        <Field label={t("academic.termName")}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("cal.startDate")}>
          <DateInput value={startsOn} onValueChange={setStartsOn} />
        </Field>
        <Field label={t("cal.endDate")} error={rangeError ?? undefined}>
          <DateInput value={endsOn} min={startsOn} onValueChange={setEndsOn} />
        </Field>
      </div>
      <Field label={t("onboarding.steps.region.gradingSystem")}>
        <Select value={grading} onValueChange={(v) => setGrading(v as GradingSystem)}>
          <SelectTrigger aria-label={t("onboarding.steps.region.gradingSystem")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRADING_SYSTEMS.map((g) => (
              <SelectItem key={g} value={g}>
                {t(`grades.systems.${g}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {showGoals ? (
        <div className="space-y-2">
          <p className="text-label">{t("academic.goals")}</p>
          <p className="text-caption text-foreground-muted">{t("academic.goalsHint")}</p>
          <ul className="space-y-1.5">
            {(goals.data ?? []).map((g) => (
              <li key={g.id} className="flex items-center gap-2 rounded-[10px] border border-border px-3 py-1.5 text-small">
                <Target aria-hidden className="size-4 text-primary-text" />
                <span className="flex-1">{g.title}</span>
                <IconButton
                  size="sm"
                  label={t("common.actions.remove")}
                  onClick={async () => {
                    await db.from("academic_goals").delete().eq("id", g.id);
                    await invalidate("goals");
                  }}
                >
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Input value={newGoal} maxLength={200} placeholder={t("academic.goalPlaceholder")} onChange={(e) => setNewGoal(e.target.value)} aria-label={t("academic.goals")} />
            <Button
              variant="secondary"
              leadingIcon={<Plus />}
              disabled={!newGoal.trim()}
              onClick={async () => {
                const title = newGoal.trim().slice(0, 200);
                setNewGoal("");
                await db.from("academic_goals").insert({ title, grading_system: grading, ...(current ? { term_id: current.id } : {}) });
                await invalidate("goals");
              }}
            >
              {t("common.actions.add")}
            </Button>
          </div>
        </div>
      ) : null}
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
