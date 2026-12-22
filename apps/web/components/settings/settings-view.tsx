"use client";

import { updateSubject, updateUserPreferences, unwrap } from "@syllo/database";
import { useQuery } from "@/lib/data/queries";
import {
  Bell,
  BookOpen,
  CalendarClock,
  CreditCard,
  Globe,
  KeyRound,
  LifeBuoy,
  Palette,
  Plug,
  Shield,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ACCOUNT_DELETION_PHRASE, checkPassword, PASSWORD_ISSUE_MESSAGE } from "@syllo/auth";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  cn,
  useToast,
} from "@syllo/ui";
import type { ThemePreference } from "@syllo/types";
import { PasswordInput } from "@/components/auth/password-input";
import { useAppSession } from "@/components/app-session";
import { AcademicForm } from "@/components/forms/academic-form";
import { AvailabilityForm } from "@/components/forms/availability-form";
import { CommitmentsEditor } from "@/components/forms/commitments-editor";
import { IntegrationsList } from "@/components/forms/integrations-list";
import { NotificationForm } from "@/components/forms/notification-form";
import { ProfileForm } from "@/components/forms/profile-form";
import { RegionForm } from "@/components/forms/region-form";
import { StudyPreferencesForm } from "@/components/forms/study-preferences-form";
import { TimetableEditor } from "@/components/forms/timetable-editor";
import { PageHeader } from "@/components/page-header";
import { ThemeSegmented } from "@/components/shell/theme-toggle";
import { ColorPicker, SubjectBadgeIcon } from "@/components/subjects/appearance-pickers";
import { DeleteAccount, ExportData, SignOutEverywhere } from "@/app/(app)/settings/account-actions";
import { errorKey, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { IntegrationStatus } from "@/lib/integrations-status";
import { applyReducedMotion } from "@/lib/motion-pref";
import { colorKeyToHex, hexToColorKey, normalizeIconName } from "@/lib/subjects/appearance";
import { PrivacyCenter } from "./privacy-center";

const SECTIONS = [
  { id: "account", icon: User },
  { id: "academic", icon: BookOpen },
  { id: "planning", icon: CalendarClock },
  { id: "integrations", icon: Plug },
  { id: "appearance", icon: Palette },
  { id: "notifications", icon: Bell },
  { id: "region", icon: Globe },
  { id: "subscription", icon: CreditCard },
  { id: "privacy", icon: Shield },
  { id: "support", icon: LifeBuoy },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

export interface SettingsServerProps {
  theme: ThemePreference;
  integrations: IntegrationStatus[];
  paymentsConfigured: boolean;
  appVersion: string;
}

function Block({ title, description, children, className }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <Card padding="lg" className={cn("space-y-5", className)}>
      <div className="space-y-1">
        <h2 className="text-h4">{title}</h2>
        {description ? <p className="text-small text-foreground-secondary">{description}</p> : null}
      </div>
      {children}
    </Card>
  );
}

function Row({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4 first:border-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-md">
        <p className="text-body font-medium">{title}</p>
        {description ? <p className="text-small text-foreground-secondary">{description}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function SettingsView(props: SettingsServerProps) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const section = (SECTIONS.find((s) => s.id === params.get("section"))?.id ?? "account") as SectionId;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t("settings.title")} description={t("settings.subtitle")} />
      <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label={t("settings.title")} className="flex gap-1 overflow-x-auto pb-1 lg:sticky lg:top-24 lg:flex-col lg:self-start">
          {SECTIONS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => router.replace(`${pathname}?section=${id}`, { scroll: false })}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2.5 rounded-[10px] px-3 text-small font-medium whitespace-nowrap",
                section === id ? "bg-primary-soft text-primary-text" : "text-foreground-secondary hover:bg-hover hover:text-foreground",
              )}
            >
              <Icon aria-hidden className="size-4" />
              {t(`settingsWeb.sections.${id}`)}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-6">
          {section === "account" && <AccountSection />}
          {section === "academic" && (
            <>
              <Block title={t("settingsWeb.profile")}>
                <ProfileForm />
              </Block>
              <Block title={t("academic.title")}>
                <AcademicForm />
              </Block>
              <Block title={t("timetable.title")} description={t("timetable.subtitle")}>
                <TimetableEditor />
              </Block>
              <Block title={t("nav.subjects")} description={t("subjectsPage.subtitle")}>
                <Button asChild variant="outline">
                  <Link href="/subjects">{t("settingsWeb.manageSubjects")}</Link>
                </Button>
              </Block>
            </>
          )}
          {section === "planning" && (
            <>
              <Block title={t("onboarding.steps.studyPreferences.title")} description={t("onboarding.steps.studyPreferences.subtitle")}>
                <StudyPreferencesForm />
              </Block>
              <Block title={t("availability.title")}>
                <AvailabilityForm />
              </Block>
              <Block title={t("commitments.title")}>
                <CommitmentsEditor />
              </Block>
            </>
          )}
          {section === "integrations" && (
            <Block title={t("settingsWeb.sections.integrations")} description={t("settingsWeb.integrationsBody")}>
              <IntegrationsList statuses={props.integrations} />
            </Block>
          )}
          {section === "appearance" && <AppearanceSection theme={props.theme} />}
          {section === "notifications" && (
            <Block title={t("settingsWeb.sections.notifications")} description={t("onboarding.steps.notifications.subtitle")}>
              <NotificationForm />
            </Block>
          )}
          {section === "region" && (
            <>
              <Block title={t("settingsWeb.sections.region")}>
                <RegionForm />
              </Block>
              <Block title={t("onboarding.steps.region.timezone")} description={t("settingsWeb.timezoneBody")}>
                <ProfileForm />
              </Block>
            </>
          )}
          {section === "subscription" && <SubscriptionSection paymentsConfigured={props.paymentsConfigured} />}
          {section === "privacy" && (
            <>
              <PrivacyCenter />
              <Block title={t("settings.privacySection")} description={t("settings.exportBody")}>
                <ExportData />
              </Block>
              <Block title={t("settings.deleteSection")} description={t("settings.deleteBody")} className="border-urgent/30">
                <DeleteAccountRow />
              </Block>
            </>
          )}
          {section === "support" && <SupportSection appVersion={props.appVersion} />}
        </div>
      </div>
    </div>
  );
}

function DeleteAccountRow() {
  const { providers } = useAppSession();
  return <DeleteAccount phrase={ACCOUNT_DELETION_PHRASE} hasPassword={providers.length === 0 || providers.includes("email")} />;
}

function AccountSection() {
  const t = useT();
  const session = useAppSession();
  const [pwOpen, setPwOpen] = useState(false);
  const hasPassword = session.providers.length === 0 || session.providers.includes("email");
  return (
    <>
      <Block title={t("settings.accountSection")}>
        <Row title={t("settings.signedInAs")} description={session.email ?? "—"}>
          <div className="flex flex-wrap gap-1.5">
            {(session.providers.length ? session.providers : ["email"]).map((p) => (
              <Badge key={p} variant="outline">
                {p === "email" ? "Email" : p[0]!.toUpperCase() + p.slice(1)}
              </Badge>
            ))}
          </div>
        </Row>
        {hasPassword ? (
          <Row title={t("settingsWeb.password")} description={t("settingsWeb.passwordBody")}>
            <Button variant="outline" leadingIcon={<KeyRound />} onClick={() => setPwOpen(true)}>
              {t("settingsWeb.changePassword")}
            </Button>
          </Row>
        ) : null}
        <Row title={t("settings.sessionsSection")} description={t("settings.sessionsBody")}>
          <SignOutEverywhere />
        </Row>
        <Row title={t("shell.signOut")}>
          <form action="/auth/sign-out" method="post">
            <Button type="submit" variant="ghost">
              {t("shell.signOut")}
            </Button>
          </form>
        </Row>
      </Block>
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
    </>
  );
}

function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  const db = useSupabase();
  const { toast } = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const issue = checkPassword(password)[0];
    if (issue) return setError(t(PASSWORD_ISSUE_MESSAGE[issue]));
    if (password !== confirm) return setError(t("auth.errors.passwordMismatch"));
    setBusy(true);
    setError(null);
    const { error: e } = await db.auth.updateUser({ password });
    setBusy(false);
    if (e) {
      setError(e.code === "reauthentication_needed" ? t("settingsWeb.reauthNeeded") : e.code === "same_password" ? t("auth.errors.samePassword") : e.code === "weak_password" ? t("auth.errors.weakPassword") : t("auth.errors.unknown"));
      return;
    }
    toast({ title: t("settingsWeb.passwordChanged"), variant: "success" });
    setPassword("");
    setConfirm("");
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" closeLabel={t("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{t("settingsWeb.changePassword")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label={t("auth.reset.newPassword")} hint={t("auth.signUp.passwordHint")}>
            <PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label={t("auth.reset.confirmPassword")}>
            <PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {error ? (
            <p role="alert" className="text-small text-urgent-text">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" loading={busy}>
              {t("auth.reset.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AppearanceSection({ theme }: { theme: ThemePreference }) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const { preferences } = useAppSession();
  const subjects = useSubjects();
  const [reduced, setReduced] = useState(preferences?.reduced_motion ?? false);
  return (
    <>
      <Block title={t("settings.appearanceSection")} description={t("settings.appearanceBody")}>
        <Row title={t("shell.appearance")}>
          <ThemeSegmented initial={theme} />
        </Row>
        <Row title={t("settingsWeb.reducedMotion")} description={t("settingsWeb.reducedMotionBody")}>
          <Switch
            checked={reduced}
            onCheckedChange={async (v) => {
              setReduced(v);
              applyReducedMotion(v);
              try {
                await updateUserPreferences(db, { reduced_motion: v });
              } catch (e) {
                toast({ title: t(errorKey(e)), variant: "error" });
              }
            }}
            aria-label={t("settingsWeb.reducedMotion")}
          />
        </Row>
      </Block>
      <Block title={t("settingsWeb.subjectColors")} description={t("settingsWeb.subjectColorsBody")}>
        {(subjects.data ?? []).length === 0 ? (
          <p className="text-small text-foreground-muted">{t("subjectsPage.emptyBody")}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {subjects.data!.map((s) => {
              const color = hexToColorKey(s.color, s.name);
              return (
                <li key={s.id} className="flex items-center gap-3 rounded-[12px] border border-border px-3 py-2">
                  <SubjectBadgeIcon color={color} icon={normalizeIconName(s.icon)} size="sm" />
                  <span className="flex-1 truncate text-small font-medium">{s.name}</span>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="sm" variant="outline">
                        {t("onboarding.steps.subjects.colorLabel")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-72">
                      <ColorPicker
                        label={t("onboarding.steps.subjects.colorLabel")}
                        value={color}
                        onChange={async (key) => {
                          try {
                            await updateSubject(db, s.id, { color: colorKeyToHex(key) });
                            await invalidate("subjects", "calendar");
                          } catch (e) {
                            toast({ title: t(errorKey(e)), variant: "error" });
                          }
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </li>
              );
            })}
          </ul>
        )}
      </Block>
    </>
  );
}

function SubscriptionSection({ paymentsConfigured }: { paymentsConfigured: boolean }) {
  const t = useT();
  const f = useFormat();
  const db = useSupabase();
  const data = useQuery({
    queryKey: ["subscription"],
    queryFn: async () => {
      const [subs, ents] = await Promise.all([
        db.from("subscriptions").select("*").order("created_at", { ascending: false }).limit(1),
        db.from("subscription_entitlements").select("*").eq("is_active", true),
      ]);
      return { subscription: unwrap(subs, "subscriptions.list")[0] ?? null, entitlements: unwrap(ents, "entitlements.list") };
    },
  });
  const sub = data.data?.subscription ?? null;
  const pro = (data.data?.entitlements ?? []).some((e) => e.entitlement === "pro" && (!e.expires_at || new Date(e.expires_at) > new Date()));
  return (
    <Block title={t("subscription.title")}>
      <Row title={pro ? t("subscription.plans.pro.name") : t("subscription.plans.free.name")} description={pro ? t("subscription.plans.pro.description") : t("subscription.plans.free.description")}>
        <div className="flex flex-col items-end gap-1">
          {sub ? <Badge variant={sub.status === "active" || sub.status === "trialing" ? "success" : "warning"}>{t(`subscription.status.${sub.status}`)}</Badge> : <Badge>{t("subscription.plans.free.price")}</Badge>}
          {sub?.current_period_end ? <span className="text-caption text-foreground-muted">{t("settingsWeb.periodEnds", { date: f.date(sub.current_period_end, "long") })}</span> : null}
        </div>
      </Row>
      <Row title={t("subscription.upgrade")} description={paymentsConfigured ? t("settingsWeb.billingSoon") : t("settingsWeb.billingNotConfigured")}>
        {/* TODO(stage2B): Stripe Checkout / customer portal via /api/v1/billing. */}
        <Button disabled>{t("common.actions.upgrade")}</Button>
      </Row>
    </Block>
  );
}

function SupportSection({ appVersion }: { appVersion: string }) {
  const t = useT();
  const db = useSupabase();
  const { toast } = useToast();
  const [kind, setKind] = useState<"bug" | "idea" | "praise" | "other">("idea");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Block title={t("settingsWeb.sections.support")}>
      <Row title={t("settingsWeb.version")} description={t("settingsWeb.versionBody")}>
        <code className="rounded-[8px] bg-background-secondary px-2 py-1 text-small">{appVersion}</code>
      </Row>
      <form
        className="grid gap-3 border-t border-border pt-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const text = message.trim();
          if (!text) return;
          setBusy(true);
          const { error } = await db.from("feedback").insert({ kind, message: text.slice(0, 5000), context: { surface: "web", version: appVersion } });
          setBusy(false);
          if (error) toast({ title: t("settings.errorGeneric"), variant: "error" });
          else {
            setMessage("");
            toast({ title: t("settingsWeb.feedbackThanks"), variant: "success" });
          }
        }}
      >
        <p className="text-body font-medium">{t("settingsWeb.feedback")}</p>
        <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
          <SelectTrigger className="w-48" aria-label={t("settingsWeb.feedbackKind")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(["idea", "bug", "praise", "other"] as const).map((k) => (
              <SelectItem key={k} value={k}>
                {t(`settingsWeb.feedbackKinds.${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Textarea rows={4} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} aria-label={t("settingsWeb.feedback")} placeholder={t("settingsWeb.feedbackPlaceholder")} />
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!message.trim()}>
            {t("settingsWeb.sendFeedback")}
          </Button>
        </div>
      </form>
    </Block>
  );
}
