/**
 * The 8 onboarding steps (same rows as the web onboarding): profile, subjects + grading system,
 * school (E-klase unavailable notice, import or manual timetable), calendar (device calendar,
 * commitments as RRULE recurring_events, sleep availability_rules, latest finish, free days),
 * study preferences, notification preferences (+ permission + push registration), plan summary.
 */
import {
  createRecurringEvent,
  createSchoolLesson,
  createSubject,
  deleteRecurringEvent,
  deleteSchoolLesson,
  softDeleteSubject,
  updateNotificationPreference,
  updateProfile,
  updateUserPreferences,
  type SylloClient,
} from "@syllo/database";
import { checkAgeEligibility } from "@syllo/auth";
import { type NotificationCategory, type StudyTimePreference, type TaskOrderPreference } from "@syllo/types";
import { todayIn } from "@syllo/utils";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { CalendarDays, Camera, ClipboardPaste, Info, PencilLine, Plus, X } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";

import { ChipRow, MultiChips } from "@/components/common/Chips";
import { TimeStepper } from "@/components/common/TimeStepper";
import { Button, Card, Checkbox, IconButton, Input, PressableCard, SegmentedControl, Text, useToast } from "@/components/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import { recordTermsConsent } from "@/lib/auth/profile";
import { useAvailability, useLessons, useNotificationPrefs, usePreferences, useRecurring, useSubjects, useTimeZone } from "@/lib/data/hooks";
import { invalidate } from "@/lib/data/queryBus";
import { calendarPermission, importDeviceEvents, listDeviceCalendars } from "@/lib/deviceCalendar";
import { useI18n, type Locale } from "@/lib/i18n";
import { getPermission, registerForPush, requestPermission } from "@/lib/notifications/device";
import { buildWeeklyRRule, COMMITMENT_TYPES, defaultSubjectAppearance, hmToMinutes, LV_DEFAULT_SUBJECTS, type CommitmentKind } from "@/lib/onboarding";
import { ignoreFailure } from "@/lib/ignoreFailure";
import { requireSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { subjectVariant } from "@/theme/tokens";

export interface StepProps {
  onNext: () => void;
  onBack?: () => void;
}

export function StepShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <Text variant="title1">{title}</Text>
        {subtitle ? <Text variant="body" tone="muted">{subtitle}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Nav({ onNext, onBack, busy, label, disabled }: StepProps & { busy?: boolean; label?: string; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
      {onBack ? <Button title={t("common.actions.back")} variant="ghost" onPress={onBack} /> : null}
      <Button title={label ?? t("common.actions.continue")} onPress={onNext} loading={busy} disabled={disabled} style={{ flex: 1 }} haptic="press" />
    </View>
  );
}

function useSave() {
  const toast = useToast();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = async (fn: (db: SylloClient) => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await fn(requireSupabase());
      after?.();
    } catch {
      toast.show({ message: t("onboarding.saveFailed"), tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

// 1 ── Welcome ────────────────────────────────────────────────────────────────
export function WelcomeStep({ onNext }: StepProps) {
  const { t, locale, setLocale } = useI18n();
  const { run, busy } = useSave();
  return (
    <StepShell title={t("onboarding.steps.welcome.title")} subtitle={t("onboarding.steps.welcome.subtitle")}>
      {(["what", "when", "how"] as const).map((p) => (
        <Text key={p} variant="body">• {t(`onboarding.steps.welcome.points.${p}`)}</Text>
      ))}
      <Text variant="footnote" tone="muted">{t("onboarding.steps.region.language")}</Text>
      <SegmentedControl<Locale>
        value={locale}
        onChange={(l) => {
          setLocale(l);
          void run((db) => updateProfile(db, { locale: l }));
        }}
        options={[{ value: "lv", label: t("language.lv") }, { value: "en", label: t("language.en") }]}
      />
      <Nav onNext={onNext} busy={busy} label={t("onboarding.steps.welcome.cta")} />
    </StepShell>
  );
}

// 2 ── Personal ───────────────────────────────────────────────────────────────
export function PersonalStep({ onNext, onBack }: StepProps) {
  const { t } = useI18n();
  const { profile, user, hasAcceptedTerms, refreshProfile } = useAuth();
  const meta = (user?.user_metadata ?? {}) as { preferred_name?: string; full_name?: string; birth_year?: number; terms_version?: string };
  const [name, setName] = useState(profile?.preferred_name ?? meta.preferred_name ?? meta.full_name?.split(" ")[0] ?? "");
  const [grade, setGrade] = useState<number | null>(profile?.grade_level ?? null);
  const [school, setSchool] = useState(profile?.school_name ?? "");
  const [birthYear, setBirthYear] = useState(profile?.birth_year ? String(profile.birth_year) : "");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { run, busy } = useSave();
  const needsBirthYear = !profile?.birth_year;
  const consentAtSignUp = typeof meta.terms_version === "string";
  const needsConsent = !hasAcceptedTerms && !consentAtSignUp;

  const save = () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = t("validation.nameRequired");
    if (needsBirthYear) {
      const ok = checkAgeEligibility(Number.parseInt(birthYear, 10), profile?.country ?? "LV", new Date());
      if (!ok.eligible) e.birthYear = t(ok.reason === "too_young" ? "validation.tooYoung" : "validation.birthYearInvalid");
    }
    if (needsConsent && !consent) e.consent = t("validation.consentRequired");
    setErrors(e);
    if (Object.keys(e).length) return;
    void run(async (db) => {
      await updateProfile(db, {
        preferred_name: name.trim().slice(0, 80),
        grade_level: grade,
        school_name: school.trim() || null,
        ...(needsBirthYear ? { birth_year: Number.parseInt(birthYear, 10) } : {}),
      });
      if (!hasAcceptedTerms) await recordTermsConsent(db, "onboarding");
      await refreshProfile();
    }, onNext);
  };

  return (
    <StepShell title={t("onboarding.steps.profile.title")} subtitle={t("onboarding.steps.profile.subtitle")}>
      <Input label={t("onboarding.steps.profile.name")} value={name} onChangeText={setName} error={errors.name} maxLength={80} autoComplete="given-name" />
      <Text variant="footnote" tone="muted">{t("onboarding.steps.profile.grade")}</Text>
      <ChipRow value={grade} onChange={setGrade} options={[null, 7, 8, 9, 10, 11, 12].map((g) => ({ value: g, label: g == null ? t("common.states.notSet") : t("onboarding.steps.profile.gradeOption", { grade: g }) }))} />
      <Input label={t("onboarding.steps.profile.school")} value={school} onChangeText={setSchool} placeholder={t("onboarding.steps.profile.schoolPlaceholder")} hint={t("onboarding.steps.profile.schoolOptional")} maxLength={160} />
      {needsBirthYear ? (
        <Input label={t("auth.signUp.birthYear")} value={birthYear} onChangeText={(v) => setBirthYear(v.replace(/\D/g, "").slice(0, 4))} error={errors.birthYear} hint={t("auth.signUp.birthYearHint")} keyboardType="number-pad" maxLength={4} />
      ) : null}
      {needsConsent ? (
        <View style={{ gap: 4 }}>
          <Checkbox checked={consent} onChange={setConsent} label={t("auth.signUp.consent")} celebrate={false} />
          {errors.consent ? <Text variant="footnote" tone="danger">{errors.consent}</Text> : null}
        </View>
      ) : null}
      <Nav onNext={save} onBack={onBack} busy={busy} />
    </StepShell>
  );
}

// 3 ── Academic (subjects + grading system) ──────────────────────────────────
export function AcademicStep({ onNext, onBack }: StepProps) {
  const { t } = useI18n();
  const { scheme } = useTheme();
  const subjects = useSubjects();
  const { profile, refreshProfile } = useAuth();
  const [custom, setCustom] = useState("");
  const [grading, setGrading] = useState<"lv_10" | "percentage">(profile?.grading_system === "percentage" ? "percentage" : "lv_10");
  const { run, busy } = useSave();
  const existing = subjects.data ?? [];
  const byName = new Map(existing.map((s) => [s.name.toLocaleLowerCase("lv"), s]));
  const names = [...LV_DEFAULT_SUBJECTS, ...existing.map((s) => s.name).filter((n) => !(LV_DEFAULT_SUBJECTS as readonly string[]).includes(n))];

  const toggle = (name: string) =>
    void run(async (db) => {
      const found = byName.get(name.toLocaleLowerCase("lv"));
      if (found) await softDeleteSubject(db, found.id);
      else {
        const look = defaultSubjectAppearance(name);
        await createSubject(db, { name: name.trim().slice(0, 80), color: look.color, icon: look.icon, sort_order: existing.length, grading_system: grading });
      }
      invalidate("subjects");
    });

  return (
    <StepShell title={t("onboarding.steps.subjects.title")} subtitle={t("onboarding.steps.subjects.subtitle")}>
      <Text variant="footnote" tone="muted">{t("onboarding.steps.subjects.selectedCount", { count: existing.length })}</Text>
      <MultiChips
        values={existing.map((s) => s.name)}
        onChange={(next) => {
          const added = next.find((n) => !existing.some((s) => s.name === n));
          const removed = existing.find((s) => !next.includes(s.name));
          if (added) toggle(added);
          else if (removed) toggle(removed.name);
        }}
        options={names.map((n) => ({ value: n, label: n, color: subjectVariant(defaultSubjectAppearance(n).color, scheme, n).solid }))}
      />
      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input label={t("onboarding.steps.subjects.addCustom")} value={custom} onChangeText={setCustom} placeholder={t("onboarding.steps.subjects.customPlaceholder")} maxLength={80} />
        </View>
        <IconButton icon={Plus} variant="primary" accessibilityLabel={t("common.actions.add")} disabled={!custom.trim()} onPress={() => { toggle(custom.trim()); setCustom(""); }} />
      </View>
      <Text variant="footnote" tone="muted">{t("onboarding.steps.region.gradingSystem")}</Text>
      <SegmentedControl value={grading} onChange={setGrading} options={[{ value: "lv_10", label: t("grades.systems.lv_10") }, { value: "percentage", label: t("grades.systems.percentage") }]} />
      <Nav onNext={() => void run(async (db) => { await updateProfile(db, { grading_system: grading }); await refreshProfile(); }, onNext)} onBack={onBack} busy={busy} disabled={existing.length === 0} />
    </StepShell>
  );
}

// 4 ── School (E-klase, import, manual timetable) ────────────────────────────
export function SchoolStep({ onNext, onBack }: StepProps) {
  const { t, intlLocale } = useI18n();
  const { colors } = useTheme();
  const subjects = useSubjects();
  const lessons = useLessons();
  const [manual, setManual] = useState(false);
  const [weekday, setWeekday] = useState(1);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [start, setStart] = useState("08:30");
  const [end, setEnd] = useState("09:10");
  const { run, busy } = useSave();
  const list = (lessons.data ?? []).filter((l) => l.weekday === weekday);

  return (
    <StepShell title={t("onboarding.steps.timetable.title")} subtitle={t("onboarding.steps.timetable.subtitle")}>
      <Card style={{ flexDirection: "row", gap: 10, backgroundColor: colors.backgroundMuted }}>
        <Info size={18} color={colors.textMuted} />
        <Text variant="footnote" tone="muted" style={{ flex: 1 }}>{t("onboarding.steps.timetable.eklaseUnavailable")}</Text>
      </Card>
      <PressableCard onPress={() => router.push("/import")} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <Camera size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{t("onboarding.steps.timetable.fromScreenshot")}</Text>
          <Text variant="footnote" tone="muted">{t("onboarding.steps.timetable.fromScreenshotHint")}</Text>
        </View>
      </PressableCard>
      <PressableCard onPress={() => router.push("/import")} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <ClipboardPaste size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{t("onboarding.steps.timetable.fromText")}</Text>
          <Text variant="footnote" tone="muted">{t("onboarding.steps.timetable.fromTextHint")}</Text>
        </View>
      </PressableCard>
      <PressableCard onPress={() => setManual(true)} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <PencilLine size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{t("onboarding.steps.timetable.manual")}</Text>
          <Text variant="footnote" tone="muted">{t("onboarding.steps.timetable.manualHint")}</Text>
        </View>
      </PressableCard>
      {manual ? (
        <Card style={{ gap: 10 }}>
          <ChipRow value={weekday} onChange={setWeekday} options={[1, 2, 3, 4, 5].map((d) => ({ value: d, label: new Date(Date.UTC(2024, 0, d)).toLocaleDateString(intlLocale, { weekday: "short", timeZone: "UTC" }) }))} />
          {list.map((l) => (
            <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text variant="caption" tone="muted" tabular>{l.start_time.slice(0, 5)}–{l.end_time.slice(0, 5)}</Text>
              <Text variant="callout" style={{ flex: 1 }}>{l.subject_id ? subjects.byId.get(l.subject_id)?.name : l.title}</Text>
              <IconButton icon={X} size={30} accessibilityLabel={t("common.actions.remove")} onPress={() => void run(async (db) => { await deleteSchoolLesson(db, l.id); invalidate("lessons"); })} />
            </View>
          ))}
          <ChipRow value={subjectId} onChange={setSubjectId} options={(subjects.data ?? []).map((s) => ({ value: s.id, label: s.short_name ?? s.name }))} />
          <TimeStepper label={t("calendar.fields.start")} value={start} onChange={setStart} step={5} />
          <TimeStepper label={t("calendar.fields.end")} value={end} onChange={setEnd} step={5} />
          <Button
            title={t("mobile.onboarding.addLesson")}
            icon={Plus}
            variant="secondary"
            disabled={!subjectId || hmToMinutes(end) <= hmToMinutes(start)}
            loading={busy}
            onPress={() =>
              void run(async (db) => {
                await createSchoolLesson(db, { weekday, start_time: start, end_time: end, subject_id: subjectId, source: "manual" });
                invalidate("lessons");
                setStart(end);
              })
            }
          />
        </Card>
      ) : null}
      <Nav onNext={onNext} onBack={onBack} label={(lessons.data ?? []).length ? t("common.actions.continue") : t("onboarding.steps.timetable.later")} />
    </StepShell>
  );
}

// 5 ── Calendar (device calendar, commitments, sleep & limits) ───────────────
export function CalendarStep({ onNext, onBack }: StepProps) {
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const toast = useToast();
  const series = useRecurring();
  const rules = useAvailability();
  const prefs = usePreferences();
  const [perm, setPerm] = useState<"granted" | "denied" | "undetermined" | "unavailable" | null>(null);
  const [calendars, setCalendars] = useState<{ id: string; title: string }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [kind, setKind] = useState<CommitmentKind>("sports");
  const [days, setDays] = useState<number[]>([]);
  const [cStart, setCStart] = useState("17:00");
  const [cEnd, setCEnd] = useState("18:30");
  const sleep = (rules.data ?? []).find((r) => r.kind === "sleep");
  const [bed, setBed] = useState(sleep?.start_time.slice(0, 5) ?? "22:30");
  const [wake, setWake] = useState(sleep?.end_time.slice(0, 5) ?? "07:00");
  const [latest, setLatest] = useState(prefs.data?.latest_finish_time.slice(0, 5) ?? "21:30");
  const [freeDays, setFreeDays] = useState<number[]>(prefs.data?.free_days ?? []);
  const { run, busy } = useSave();
  const weekdays = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ value: d, label: new Date(Date.UTC(2024, 0, d)).toLocaleDateString(intlLocale, { weekday: "short", timeZone: "UTC" }) }));

  useEffect(() => {
    void calendarPermission(false).then(setPerm);
  }, []);

  const connect = async () => {
    const p = await calendarPermission(true);
    setPerm(p);
    if (p === "granted") setCalendars(await listDeviceCalendars());
  };

  const save = () =>
    void run(async (db) => {
      if (picked.length) {
        const n = await importDeviceEvents(db, picked, tz);
        toast.show({ message: t("mobile.onboarding.calendarImported", { count: n }) });
      }
      const { error } = await db.from("availability_rules").delete().eq("kind", "sleep");
      if (error) throw error;
      const ins = await db.from("availability_rules").insert([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ kind: "sleep" as const, weekday, start_time: bed, end_time: wake, label: "sleep" })));
      if (ins.error) throw ins.error;
      await updateUserPreferences(db, { latest_finish_time: latest, free_days: freeDays });
      invalidate("availability", "preferences", "events");
    }, onNext);

  return (
    <StepShell title={t("onboarding.steps.availability.title")} subtitle={t("onboarding.steps.availability.subtitle")}>
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
          <CalendarDays size={20} color="#635BFF" />
          <Text variant="bodyStrong" style={{ flex: 1 }}>{t("mobile.onboarding.deviceCalendar")}</Text>
        </View>
        <Text variant="footnote" tone="muted">{t("mobile.onboarding.deviceCalendarWhy")}</Text>
        {perm === "granted" && calendars.length ? (
          <MultiChips values={picked} onChange={setPicked} options={calendars.map((c) => ({ value: c.id, label: c.title }))} />
        ) : perm === "denied" ? (
          <>
            <Text variant="footnote" tone="warning">{t("mobile.permissions.calendarDenied")}</Text>
            <Button title={t("onboarding.steps.notifications.openSettings")} variant="secondary" size="sm" onPress={() => void Linking.openSettings()} />
          </>
        ) : perm === "unavailable" ? (
          <Text variant="footnote" tone="muted">{t("common.states.unavailable")}</Text>
        ) : (
          <Button title={t("mobile.onboarding.connectCalendar")} variant="secondary" size="sm" onPress={() => void connect()} />
        )}
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="bodyStrong">{t("onboarding.steps.availability.addCommitment")}</Text>
        {(series.data ?? []).map((s) => (
          <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text variant="callout" style={{ flex: 1 }}>{s.title} · {s.start_time.slice(0, 5)}</Text>
            <IconButton icon={X} size={30} accessibilityLabel={t("common.actions.remove")} onPress={() => void run(async (db) => { await deleteRecurringEvent(db, s.id); invalidate("recurring"); })} />
          </View>
        ))}
        <ChipRow value={kind} onChange={setKind} options={(Object.keys(COMMITMENT_TYPES) as CommitmentKind[]).map((k) => ({ value: k, label: t(`onboarding.steps.availability.commitmentTypes.${k}`) }))} />
        <MultiChips values={days} onChange={setDays} options={weekdays} />
        <TimeStepper label={t("calendar.fields.start")} value={cStart} onChange={setCStart} />
        <TimeStepper label={t("calendar.fields.end")} value={cEnd} onChange={setCEnd} />
        <Button
          title={t("common.actions.add")}
          icon={Plus}
          variant="secondary"
          size="sm"
          disabled={!days.length || hmToMinutes(cEnd) <= hmToMinutes(cStart)}
          onPress={() =>
            void run(async (db) => {
              await createRecurringEvent(db, {
                title: t(`onboarding.steps.availability.commitmentTypes.${kind}`).slice(0, 300),
                event_type: COMMITMENT_TYPES[kind],
                rrule: buildWeeklyRRule(days),
                starts_on: todayIn(tz, new Date()),
                start_time: cStart,
                duration_minutes: hmToMinutes(cEnd) - hmToMinutes(cStart),
                timezone: tz,
                is_fixed: true,
                is_protected: kind !== "other",
              });
              invalidate("recurring");
              setDays([]);
            })
          }
        />
      </Card>
      <Card style={{ gap: 10 }}>
        <TimeStepper label={t("onboarding.steps.availability.sleep")} value={bed} onChange={setBed} />
        <TimeStepper label={t("mobile.onboarding.wake")} value={wake} onChange={setWake} />
        <TimeStepper label={t("onboarding.steps.availability.latestFinish")} value={latest} onChange={setLatest} />
        <Text variant="footnote" tone="muted">{t("onboarding.steps.availability.freeDays")}</Text>
        <MultiChips values={freeDays} onChange={setFreeDays} options={weekdays} />
      </Card>
      <Nav onNext={save} onBack={onBack} busy={busy} />
    </StepShell>
  );
}

// 6 ── Study preferences ──────────────────────────────────────────────────────
export function StudyStep({ onNext, onBack }: StepProps) {
  const { t } = useI18n();
  const prefs = usePreferences();
  const subjects = useSubjects();
  const p = prefs.data;
  const [periods, setPeriods] = useState<StudyTimePreference[]>(p?.preferred_study_periods ?? []);
  const [session, setSession] = useState(p?.session_length_minutes ?? 45);
  const [breakLen, setBreak] = useState(p?.break_length_minutes ?? 10);
  const [maxDaily, setMaxDaily] = useState(p?.max_daily_study_minutes ?? 180);
  const [order, setOrder] = useState<TaskOrderPreference>(p?.task_order_preference ?? "mixed");
  const [hardest, setHardest] = useState<string[]>(p?.hardest_subject_ids ?? []);
  const [lead, setLead] = useState(p?.test_prep_lead_days ?? 4);
  const [weekends, setWeekends] = useState(p?.weekend_available ?? true);
  const [auto, setAuto] = useState(p?.auto_reschedule ?? false);
  const { run, busy } = useSave();
  const mins = (m: number) => t("onboarding.steps.studyPreferences.minutesOption", { minutes: m });
  return (
    <StepShell title={t("onboarding.steps.studyPreferences.title")} subtitle={t("onboarding.steps.studyPreferences.subtitle")}>
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.preferredPeriods")}</Text>
      <MultiChips values={periods} onChange={setPeriods} options={(["morning", "afternoon", "evening", "night", "flexible"] as const).map((x) => ({ value: x, label: t(`onboarding.steps.studyPreferences.periods.${x}`) }))} />
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.sessionLength")}</Text>
      <ChipRow value={session} onChange={setSession} options={[25, 30, 45, 60, 90].map((m) => ({ value: m, label: mins(m) }))} />
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.breakLength")}</Text>
      <ChipRow value={breakLen} onChange={setBreak} options={[5, 10, 15, 20].map((m) => ({ value: m, label: mins(m) }))} />
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.maxDaily")}</Text>
      <ChipRow value={maxDaily} onChange={setMaxDaily} options={[60, 90, 120, 180, 240].map((m) => ({ value: m, label: mins(m) }))} />
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.taskOrder")}</Text>
      <SegmentedControl value={order} onChange={setOrder} options={(["hard_first", "easy_first", "mixed"] as const).map((o) => ({ value: o, label: t(`onboarding.steps.studyPreferences.taskOrder.${o}`) }))} />
      {(subjects.data ?? []).length ? (
        <>
          <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.hardestSubjects")}</Text>
          <MultiChips values={hardest} onChange={setHardest} options={(subjects.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </>
      ) : null}
      <Text variant="footnote" tone="muted">{t("onboarding.steps.studyPreferences.questions.testPrepLead")}</Text>
      <ChipRow value={lead} onChange={setLead} options={[1, 2, 3, 4, 5, 7].map((d) => ({ value: d, label: t("onboarding.steps.studyPreferences.testPrepLeadOption", { days: d }) }))} />
      <Checkbox checked={weekends} onChange={setWeekends} label={t("onboarding.steps.studyPreferences.questions.weekends")} celebrate={false} />
      <Checkbox checked={auto} onChange={setAuto} label={t("onboarding.steps.studyPreferences.questions.autoReschedule")} celebrate={false} />
      <Text variant="caption" tone="subtle">{t("onboarding.steps.studyPreferences.autoRescheduleHint")}</Text>
      <Nav
        onNext={() =>
          void run(async (db) => {
            await updateUserPreferences(db, {
              preferred_study_periods: periods.length ? periods : ["flexible"],
              session_length_minutes: session,
              break_length_minutes: breakLen,
              max_daily_study_minutes: maxDaily,
              task_order_preference: order,
              hardest_subject_ids: hardest,
              test_prep_lead_days: lead,
              weekend_available: weekends,
              auto_reschedule: auto,
            });
            invalidate("preferences");
          }, onNext)
        }
        onBack={onBack}
        busy={busy}
      />
    </StepShell>
  );
}

// 7 ── Notifications ──────────────────────────────────────────────────────────
const OPTIONS: { key: string; categories: NotificationCategory[] }[] = [
  { key: "morningBriefing", categories: ["morning_briefing"] },
  { key: "deadlines", categories: ["homework_deadline"] },
  { key: "assessments", categories: ["assessment_reminder", "preparation_recommendation"] },
  { key: "studySessions", categories: ["study_session_reminder", "missed_study_session"] },
  { key: "lessons", categories: ["upcoming_lesson"] },
  { key: "eveningSummary", categories: ["evening_summary"] },
  { key: "weeklyReport", categories: ["weekly_report"] },
];

export function NotificationsStep({ onNext, onBack }: StepProps) {
  const { t, locale } = useI18n();
  const rows = useNotificationPrefs();
  const prefs = usePreferences();
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [quiet, setQuiet] = useState(prefs.data?.quiet_hours_enabled ?? true);
  const [qs, setQs] = useState(prefs.data?.quiet_hours_start.slice(0, 5) ?? "22:00");
  const [qe, setQe] = useState(prefs.data?.quiet_hours_end.slice(0, 5) ?? "07:00");
  const [perm, setPerm] = useState<string | null>(null);
  const { run, busy } = useSave();
  const isOn = (o: (typeof OPTIONS)[number]) => on[o.key] ?? o.categories.every((c) => (rows.data ?? []).find((r) => r.category === c)?.enabled ?? c !== "upcoming_lesson");

  useEffect(() => {
    void getPermission().then(setPerm);
  }, []);

  const save = () =>
    void run(async (db) => {
      const existing = new Set((rows.data ?? []).map((r) => r.category));
      for (const o of OPTIONS)
        for (const c of o.categories) {
          if (existing.has(c)) await updateNotificationPreference(db, c, { enabled: isOn(o) });
          else {
            const { error } = await db.from("notification_preferences").insert({ category: c, enabled: isOn(o) });
            if (error) throw error;
          }
        }
      await updateUserPreferences(db, { quiet_hours_enabled: quiet, quiet_hours_start: qs, quiet_hours_end: qe });
      invalidate("notification_prefs", "preferences");
      if (perm === "granted") await ignoreFailure(registerForPush(locale), "register for push; retried on next launch");
    }, onNext);

  return (
    <StepShell title={t("onboarding.steps.notifications.title")} subtitle={t("onboarding.steps.notifications.subtitle")}>
      {OPTIONS.map((o) => (
        <View key={o.key} style={{ gap: 2 }}>
          <Checkbox checked={isOn(o)} onChange={(v) => setOn((s) => ({ ...s, [o.key]: v }))} label={t(`onboarding.steps.notifications.options.${o.key}`)} celebrate={false} />
          <Text variant="caption" tone="subtle" style={{ paddingLeft: 36 }}>{t(`onboarding.steps.notifications.options.${o.key}Hint`)}</Text>
        </View>
      ))}
      <Checkbox checked={quiet} onChange={setQuiet} label={t("onboarding.steps.notifications.quietHours")} celebrate={false} />
      {quiet ? (
        <>
          <TimeStepper label={t("calendar.fields.start")} value={qs} onChange={setQs} />
          <TimeStepper label={t("calendar.fields.end")} value={qe} onChange={setQe} />
        </>
      ) : null}
      <Card style={{ gap: 8 }}>
        <Text variant="footnote" tone="muted">{t("mobile.permissions.notificationsWhy")}</Text>
        {perm === "granted" ? (
          <Text variant="footnote" tone="success">{t("common.states.enabled")}</Text>
        ) : perm === "denied" ? (
          <>
            <Text variant="footnote" tone="warning">{t("onboarding.steps.notifications.permissionDenied")}</Text>
            <Button title={t("onboarding.steps.notifications.openSettings")} size="sm" variant="secondary" onPress={() => void Linking.openSettings()} />
          </>
        ) : perm === "unavailable" ? null : (
          <Button title={t("onboarding.steps.notifications.allow")} size="sm" variant="secondary" onPress={() => void requestPermission().then(setPerm)} />
        )}
      </Card>
      <Nav onNext={save} onBack={onBack} busy={busy} />
    </StepShell>
  );
}

// 8 ── Plan summary ───────────────────────────────────────────────────────────
export function PlanStep({ onBack, onFinish }: { onBack?: () => void; onFinish: () => Promise<void> }) {
  const { t } = useI18n();
  const { profile } = useAuth();
  const subjects = useSubjects();
  const lessons = useLessons();
  const series = useRecurring();
  const [busy, setBusy] = useState(false);
  return (
    <StepShell title={t("onboarding.steps.done.title", { name: profile?.preferred_name ?? "" })} subtitle={t("onboarding.steps.done.subtitle")}>
      <Card style={{ gap: 8 }}>
        <Text variant="body">• {t("common.count.subjects", { count: subjects.data?.length ?? 0 })}</Text>
        <Text variant="body">• {t("common.count.lessons", { count: lessons.data?.length ?? 0 })}</Text>
        <Text variant="body">• {t("common.count.events", { count: series.data?.length ?? 0 })}</Text>
        <Text variant="footnote" tone="muted">{t("mobile.onboarding.planHonest")}</Text>
      </Card>
      <Button title={t("onboarding.steps.done.importNext")} variant="secondary" onPress={() => router.push("/import")} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        {onBack ? <Button title={t("common.actions.back")} variant="ghost" onPress={onBack} /> : null}
        <Button title={t("onboarding.steps.done.cta")} loading={busy} style={{ flex: 1 }} onPress={() => { setBusy(true); void onFinish().finally(() => setBusy(false)); }} haptic="press" />
      </View>
    </StepShell>
  );
}
