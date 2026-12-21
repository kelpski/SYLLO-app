import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { ACCOUNT_DELETION_PHRASE } from "@syllo/auth";
import { LanguageSwitcher } from "@/components/language-switcher";
import { PageHeader } from "@/components/page-header";
import { ThemeSegmented } from "@/components/shell/theme-toggle";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { DeleteAccount, ExportData, SignOutEverywhere } from "./account-actions";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("settings.title") };
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-md space-y-1">
        <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
        {description ? <p className="text-sm text-foreground-secondary">{description}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

// TODO(stage2): add profile, school, study preferences and notification settings.
export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const { t } = await getT();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const appMeta = (user.claims.app_metadata ?? {}) as { providers?: unknown };
  const providers = Array.isArray(appMeta.providers) ? appMeta.providers.filter((p): p is string => typeof p === "string") : [];
  const hasPassword = providers.length === 0 || providers.includes("email");

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("settings.title")} description={t("settings.subtitle")} />
      <div className="space-y-6">
        <Card className="divide-y divide-border">
          <Section title={t("settings.accountSection")}>
            <div className="text-right text-sm">
              <p className="text-foreground-muted">{t("settings.signedInAs")}</p>
              <p className="font-medium text-foreground">{user.email ?? "—"}</p>
              {providers.length ? (
                <p className="mt-1 text-xs text-foreground-muted">
                  {t("settings.signInMethods")}: {providers.map((p) => (p === "email" ? "Email" : p[0]!.toUpperCase() + p.slice(1))).join(", ")}
                </p>
              ) : null}
            </div>
          </Section>
          <Section title={t("settings.appearanceSection")} description={t("settings.appearanceBody")}>
            <ThemeSegmented initial={theme} />
          </Section>
          <Section title={t("settings.languageSection")} description={t("settings.languageBody")}>
            <LanguageSwitcher />
          </Section>
        </Card>

        <Card className="divide-y divide-border">
          <Section title={t("settings.sessionsSection")} description={t("settings.sessionsBody")}>
            <SignOutEverywhere />
          </Section>
          <Section title={t("settings.privacySection")} description={t("settings.exportBody")}>
            <ExportData />
          </Section>
          <Section title={t("settings.deleteSection")} description={t("settings.deleteBody")}>
            <DeleteAccount phrase={ACCOUNT_DELETION_PHRASE} hasPassword={hasPassword} />
          </Section>
        </Card>
      </div>
    </div>
  );
}
