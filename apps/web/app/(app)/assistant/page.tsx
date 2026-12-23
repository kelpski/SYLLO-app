import { createAiProvider, loadAiConfig } from "@syllo/ai";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AssistantView } from "@/components/assistant/assistant-view";
import PageSkeleton from "@/components/page-skeleton";
import { getT } from "@/lib/i18n/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.assistant") };
}

export const dynamic = "force-dynamic";

/** AI assistant. Availability is decided on the server so the page never pretends to work without keys. */
export default function Page() {
  const aiConfigured = createAiProvider(loadAiConfig(process.env)) !== null;
  const serverConfigured = getSupabaseAdminClient() !== null;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AssistantView aiConfigured={aiConfigured} serverConfigured={serverConfigured} />
    </Suspense>
  );
}
