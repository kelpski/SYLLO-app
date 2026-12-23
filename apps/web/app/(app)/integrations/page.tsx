import type { Metadata } from "next";
import { Suspense } from "react";
import { IntegrationsPage } from "@/components/integrations/integrations-page";
import PageSkeleton from "@/components/page-skeleton";
import { getT } from "@/lib/i18n/server";
import { integrationStatuses } from "@/lib/integrations-status";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.integrations") };
}

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <IntegrationsPage catalog={integrationStatuses()} />
    </Suspense>
  );
}
