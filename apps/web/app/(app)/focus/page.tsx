import type { Metadata } from "next";
import { Timer } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.focus") };
}

// TODO(stage2): replace with the real focus feature.
export default function Page() {
  return <BeingBuilt navKey="focus" icon={Timer} descriptionKey="placeholder.focus" />;
}
