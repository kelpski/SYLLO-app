import { createAiProvider, loadAiConfig } from "@syllo/ai";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SmartImport } from "@/components/import/smart-import";
import PageSkeleton from "@/components/page-skeleton";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("import.title") };
}

export const dynamic = "force-dynamic";

export default function Page() {
  const aiConfigured = createAiProvider(loadAiConfig(process.env)) !== null;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SmartImport aiConfigured={aiConfigured} />
    </Suspense>
  );
}
