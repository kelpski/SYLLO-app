"use client";

import { checkAgeEligibility } from "@syllo/auth";
import { updateProfile } from "@syllo/database";
import { Button, Checkbox, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@syllo/ui";
import { useMemo, useState, type ReactNode } from "react";
import { useAppSession } from "@/components/app-session";
import { COUNTRY_CODES, countryName, isValidTimeZone, timeZones } from "@/lib/data/options";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale, useT } from "@/lib/i18n/client";
import { useSave } from "./use-save";

const NONE = "__none__";

export function ProfileForm({ submitLabel, onSaved, secondary }: { submitLabel?: string; onSaved?: () => void; secondary?: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const { profile } = useAppSession();
  const { saving, error, run } = useSave();
  const [name, setName] = useState(profile.preferred_name ?? "");
  const [country, setCountry] = useState(profile.country || "LV");
  const [grade, setGrade] = useState(profile.grade_level ? String(profile.grade_level) : NONE);
  const [school, setSchool] = useState(profile.school_name ?? "");
  const [timeZone, setTimeZone] = useState(profile.timezone || "Europe/Riga");
  const [birthYear, setBirthYear] = useState(profile.birth_year ? String(profile.birth_year) : "");
  const [confirmAge, setConfirmAge] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const zones = useMemo(() => timeZones(), []);
  const needsBirthYear = profile.birth_year == null;

  const year = Number(birthYear);
  const age = birthYear.length === 4 ? checkAgeEligibility(year, country, new Date()) : null;
  const askConfirm = Boolean(age?.eligible && age.requiresParentalConsent && age.possibleAge && age.possibleAge.max >= age.digitalConsentAge);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t("auth.errors.firstNameRequired");
    else if (name.trim().length > 80) e.name = t("errors.invalid.tooLong", { max: 80 });
    if (school.length > 160) e.school = t("errors.invalid.tooLong", { max: 160 });
    if (!isValidTimeZone(timeZone)) e.timeZone = t("errors.invalid.title");
    if (needsBirthYear) {
      if (!age) e.birthYear = t("auth.errors.birthYearRequired");
      else if (!age.eligible) e.birthYear = age.reason === "too_young" ? t("auth.errors.tooYoung", { age: age.minimumAge }) : t("auth.errors.birthYearInvalid");
      else if (age.requiresParentalConsent && !askConfirm) e.birthYear = t("auth.errors.parentalConsentRequired", { age: age.digitalConsentAge });
      else if (askConfirm && !confirmAge) e.confirmAge = t("auth.errors.confirmAgeRequired");
    }
    setFieldErrors(e);
    if (Object.keys(e).length) return;
    const ok = await run(() =>
      updateProfile(db, {
        preferred_name: name.trim(),
        country,
        grade_level: grade === NONE ? null : Number(grade),
        school_name: school.trim() || null,
        timezone: timeZone,
        ...(needsBirthYear ? { birth_year: year } : {}),
      }),
    );
    if (ok) onSaved?.();
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("onboarding.steps.profile.name")} error={fieldErrors.name} required>
          <Input value={name} maxLength={80} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("onboardingWeb.country")}>
          <Select value={country} onValueChange={setCountry}>
            <SelectTrigger aria-label={t("onboardingWeb.country")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COUNTRY_CODES.map((c) => (
                <SelectItem key={c} value={c}>
                  {countryName(c, locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t("onboarding.steps.profile.grade")}>
          <Select value={grade} onValueChange={setGrade}>
            <SelectTrigger aria-label={t("onboarding.steps.profile.grade")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("common.states.notSet")}</SelectItem>
              {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((g) => (
                <SelectItem key={g} value={g}>
                  {t("onboarding.steps.profile.gradeOption", { grade: g })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t("onboarding.steps.region.timezone")} error={fieldErrors.timeZone}>
          <Select value={timeZone} onValueChange={setTimeZone}>
            <SelectTrigger aria-label={t("onboarding.steps.region.timezone")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              {zones.map((z) => (
                <SelectItem key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label={t("onboarding.steps.profile.school")} hint={t("onboarding.steps.profile.schoolOptional")} error={fieldErrors.school}>
        <Input value={school} maxLength={160} placeholder={t("onboarding.steps.profile.schoolPlaceholder")} onChange={(e) => setSchool(e.target.value)} />
      </Field>
      {needsBirthYear ? (
        <div className="space-y-3">
          <Field label={t("auth.signUp.birthYear")} hint={t("auth.signUp.birthYearHint")} error={fieldErrors.birthYear}>
            <Input inputMode="numeric" maxLength={4} value={birthYear} onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, "").slice(0, 4))} />
          </Field>
          {askConfirm && age ? (
            <label className="flex items-start gap-2 text-small">
              <Checkbox checked={confirmAge} onCheckedChange={(c) => setConfirmAge(c === true)} aria-invalid={Boolean(fieldErrors.confirmAge) || undefined} />
              <span>
                {t("auth.signUp.confirmAge", { age: age.digitalConsentAge })}
                <span className="block text-caption text-foreground-muted">{t("auth.signUp.confirmAgeHint", { year, younger: age.possibleAge!.min })}</span>
                {fieldErrors.confirmAge ? <span className="block text-caption text-urgent-text">{fieldErrors.confirmAge}</span> : null}
              </span>
            </label>
          ) : null}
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
