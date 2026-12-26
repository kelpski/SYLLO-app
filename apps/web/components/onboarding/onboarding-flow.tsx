"use client";

import { GeneratePlanButton } from "@/components/planning/proposal-dialog";
import { updateProfile } from "@syllo/database";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, ClipboardPaste, FileUp, Image as ImageIcon, LogOut, PencilLine, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Badge, Button, Card, Logo, ProgressSteps, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, useShouldReduceMotion, useToast } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { AcademicForm } from "@/components/forms/academic-form";
import { AvailabilityForm } from "@/components/forms/availability-form";
import { CommitmentsEditor } from "@/components/forms/commitments-editor";
import { IntegrationsList } from "@/components/forms/integrations-list";
import { NotificationForm } from "@/components/forms/notification-form";
import { ProfileForm } from "@/components/forms/profile-form";
import { StudyPreferencesForm } from "@/components/forms/study-preferences-form";
import { TimetableEditor } from "@/components/forms/timetable-editor";
import { errorKey, useLessons, useRecurringEvents, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { setLocaleAction } from "@/lib/i18n/actions";
import { LOCALES, type Locale } from "@/lib/i18n/core";
import { useLocale, useT } from "@/lib/i18n/client";
import type { IntegrationStatus } from "@/lib/integrations-status";
import { SubjectPicker } from "./subject-picker";
import { WelcomeDemo } from "./welcome-demo";

const STEPS = ["welcome", "personal", "academic", "school", "calendar", "study", "notifications", "plan"] as const;
export const ONBOARDING_STEP_COUNT = STEPS.length;

export function OnboardingFlow({ initialStep, integrations }: { initialStep: number; integrations: IntegrationStatus[] }) {
  const t = useT();
  const db = useSupabase();
  const router = useRouter();
  const reduce = useShouldReduceMotion();
  const { toast } = useToast();
  const [step, setStep] = useState(Math.min(Math.max(initialStep, 0), STEPS.length - 1));
  const [direction, setDirection] = useState(1);

  const go = async (next: number) => {
    setDirection(next > step ? 1 : -1);
    setStep(next);
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    try {
      // Persist progress so the student can resume on any device.
      await updateProfile(db, { onboarding_step: next });
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
    }
  };
  const next = () => void go(step + 1);
  const back = step > 0 ? <Button variant="ghost" leadingIcon={<ArrowLeft />} onClick={() => void go(step - 1)}>{t("common.actions.back")}</Button> : undefined;
  const continueLabel = t("common.actions.continue");

  const content: Record<(typeof STEPS)[number], ReactNode> = {
    welcome: <WelcomeStep onNext={next} />,
    personal: (
      <StepShell title={t("onboarding.steps.profile.title")} subtitle={t("onboarding.steps.profile.subtitle")}>
        <ProfileForm submitLabel={continueLabel} onSaved={next} secondary={back} />
      </StepShell>
    ),
    academic: (
      <StepShell title={t("onboardingWeb.academicTitle")} subtitle={t("onboardingWeb.academicSubtitle")}>
        <SubjectPicker />
        <div className="border-t border-border pt-6">
          <AcademicForm submitLabel={continueLabel} onSaved={next} secondary={back} />
        </div>
      </StepShell>
    ),
    school: <SchoolStep integrations={integrations} back={back} onNext={next} />,
    calendar: (
      <StepShell title={t("onboardingWeb.calendarTitle")} subtitle={t("onboardingWeb.calendarSubtitle")}>
        <IntegrationsList statuses={integrations} only={["google_calendar", "outlook_calendar", "ics_import"]} />
        <section className="space-y-3">
          <h3 className="text-h4">{t("commitments.title")}</h3>
          <CommitmentsEditor />
        </section>
        <section className="space-y-3 border-t border-border pt-6">
          <h3 className="text-h4">{t("availability.title")}</h3>
          <AvailabilityForm submitLabel={continueLabel} onSaved={next} secondary={back} />
        </section>
      </StepShell>
    ),
    study: (
      <StepShell title={t("onboarding.steps.studyPreferences.title")} subtitle={t("onboarding.steps.studyPreferences.subtitle")}>
        <StudyPreferencesForm submitLabel={continueLabel} onSaved={next} secondary={back} />
      </StepShell>
    ),
    notifications: (
      <StepShell title={t("onboarding.steps.notifications.title")} subtitle={t("onboarding.steps.notifications.subtitle")}>
        <NotificationForm submitLabel={continueLabel} onSaved={next} secondary={back} />
      </StepShell>
    ),
    plan: <PlanStep back={back} onFinished={() => { router.push("/overview"); router.refresh(); }} />,
  };

  const id = STEPS[step]!;
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center gap-6 px-6 py-4">
          <Logo size={26} />
          <ProgressSteps
            className="flex-1"
            steps={STEPS.map((s) => ({ id: s, label: t(`onboardingWeb.steps.${s}`) }))}
            current={step}
            progressLabel={t("onboarding.progress", { current: step + 1, total: STEPS.length })}
            aria-label={t("onboarding.title")}
          />
          <form action="/auth/sign-out" method="post">
            <Button type="submit" variant="ghost" size="sm" leadingIcon={<LogOut />}>
              <span className="hidden sm:inline">{t("onboarding.signOut")}</span>
            </Button>
          </form>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={id}
            custom={direction}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: direction * 32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: direction * -32 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
          >
            {content[id]}
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

function StepShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-h1">{title}</h1>
        {subtitle ? <p className="max-w-2xl text-body-lg text-foreground-secondary">{subtitle}</p> : null}
      </div>
      <div className="space-y-6">{children}</div>
    </div>
  );
}

function WelcomeStep({ onNext }: { onNext: () => void }) {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const points = ["what", "when", "how"] as const;
  return (
    <div className="grid items-center gap-12 lg:grid-cols-2">
      <div className="space-y-6">
        <Badge variant="primary" size="md">
          <Sparkles aria-hidden /> {t("common.tagline")}
        </Badge>
        <h1 className="text-display leading-[1.05]">{t("onboardingWeb.headline")}</h1>
        <p className="text-body-lg text-foreground-secondary">{t("onboardingWeb.subtitle")}</p>
        <ul className="space-y-2">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-2 text-body">
              <span aria-hidden className="size-1.5 rounded-full bg-primary" />
              {t(`onboarding.steps.welcome.points.${p}`)}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-4">
          <Button size="lg" trailingIcon={<ArrowRight />} onClick={onNext}>
            {t("onboarding.steps.welcome.cta")}
          </Button>
          <label className="space-y-1.5">
            <span className="block text-caption text-foreground-muted">{t("onboardingWeb.welcomeLanguage")}</span>
            <Select
              value={locale}
              disabled={pending}
              onValueChange={(v) =>
                start(async () => {
                  // The cookie still switches the language now; tell the student it wasn't saved to the profile.
                  await updateProfile(db, { locale: v as Locale }).catch((e: unknown) => toast({ title: t(errorKey(e)), variant: "error" }));
                  await setLocaleAction(v);
                })
              }
            >
              <SelectTrigger className="w-40" aria-label={t("onboardingWeb.welcomeLanguage")}>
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
          </label>
        </div>
      </div>
      <WelcomeDemo />
    </div>
  );
}

function SchoolStep({ integrations, back, onNext }: { integrations: IntegrationStatus[]; back?: ReactNode; onNext: () => void }) {
  const t = useT();
  const [manual, setManual] = useState(false);
  const options = [
    { key: "screenshot", icon: ImageIcon, href: "/import?source=screenshot" },
    { key: "paste", icon: ClipboardPaste, href: "/import?source=text" },
    { key: "timetable", icon: FileUp, href: "/import?source=timetable" },
  ] as const;
  return (
    <StepShell title={t("onboardingWeb.schoolTitle")} subtitle={t("onboardingWeb.schoolSubtitle")}>
      <IntegrationsList statuses={integrations} only={["eklase"]} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {options.map(({ key, icon: Icon, href }) => (
          <Link key={key} href={href} className="block">
            <Card variant="interactive" padding="md" className="h-full space-y-2">
              <Icon aria-hidden className="size-5 text-primary-text" />
              <p className="text-body font-semibold">{t(`onboardingWeb.importOption.${key}`)}</p>
              <Badge>{t("common.states.comingSoon")}</Badge>
            </Card>
          </Link>
        ))}
        <button type="button" onClick={() => setManual(true)} className="text-left">
          <Card variant="interactive" padding="md" className="h-full space-y-2 border-primary/40">
            <PencilLine aria-hidden className="size-5 text-primary-text" />
            <p className="text-body font-semibold">{t("onboardingWeb.importOption.manual")}</p>
            <p className="text-caption text-foreground-muted">{t("onboarding.steps.timetable.manualHint")}</p>
          </Card>
        </button>
      </div>
      <p className="text-small text-foreground-muted">{t("onboardingWeb.importSoon")}</p>
      {manual ? (
        <section className="space-y-3">
          <h3 className="text-h4">{t("timetable.title")}</h3>
          <p className="text-small text-foreground-secondary">{t("timetable.subtitle")}</p>
          <TimetableEditor />
        </section>
      ) : null}
      <div className="flex items-center justify-between">
        {back ?? <span />}
        <div className="flex gap-2">
          {!manual ? (
            <Button variant="ghost" onClick={onNext}>
              {t("onboarding.steps.timetable.later")}
            </Button>
          ) : null}
          <Button trailingIcon={<ArrowRight />} onClick={onNext}>
            {t("common.actions.continue")}
          </Button>
        </div>
      </div>
    </StepShell>
  );
}

function PlanStep({ back, onFinished }: { back?: ReactNode; onFinished: () => void }) {
  const t = useT();
  const db = useSupabase();
  const session = useAppSession();
  const subjects = useSubjects();
  const lessons = useLessons();
  const series = useRecurringEvents();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const finish = async () => {
    setBusy(true);
    try {
      await updateProfile(db, { onboarding_completed_at: new Date().toISOString(), onboarding_step: STEPS.length });
      onFinished();
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
      setBusy(false);
    }
  };
  const rows = [
    t("onboardingWeb.summary.subjects", { count: subjects.data?.length ?? 0 }),
    t("onboardingWeb.summary.lessons", { count: lessons.data?.length ?? 0 }),
    t("onboardingWeb.summary.commitments", { count: series.data?.length ?? 0 }),
  ];
  return (
    <StepShell title={t("onboarding.steps.done.title", { name: session.profile.preferred_name ?? "" })} subtitle={t("onboardingWeb.planSubtitle")}>
      <Card variant="ai" padding="lg" className="space-y-4">
        <h2 className="text-h3">{t("onboardingWeb.planTitle")}</h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {rows.map((r) => (
            <li key={r} className="rounded-[14px] border border-border bg-card px-4 py-3 text-body font-medium">
              {r}
            </li>
          ))}
        </ul>
        <p className="text-small text-foreground-secondary">{t("onboardingWeb.planHonest")}</p>
        <GeneratePlanButton label={t("planWeb.generatePlan")} size="sm" />
      </Card>
      <div className="flex items-center justify-between">
        {back ?? <span />}
        <Button size="lg" trailingIcon={<ArrowRight />} loading={busy} loadingText={t("onboardingWeb.finishing")} onClick={() => void finish()}>
          {t("onboardingWeb.finish")}
        </Button>
      </div>
    </StepShell>
  );
}
