import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.assistant") };
}

// TODO(stage2): replace with the real assistant feature.
export default function Page() {
  return <BeingBuilt navKey="assistant" icon={Sparkles} descriptionKey="placeholder.assistant" />;
}
