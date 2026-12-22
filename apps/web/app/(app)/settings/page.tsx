import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import PageSkeleton from "@/components/page-skeleton";
import { SettingsView } from "@/components/settings/settings-view";
import { getT } from "@/lib/i18n/server";
import { integrationStatuses } from "@/lib/integrations-status";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("settings.title") };
}

export default async function SettingsPage() {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? process.env.npm_package_version ?? "dev";
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SettingsView
        theme={theme}
        integrations={integrationStatuses()}
        paymentsConfigured={Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_PRO_MONTHLY)}
        appVersion={`web ${version}`}
      />
    </Suspense>
  );
}
