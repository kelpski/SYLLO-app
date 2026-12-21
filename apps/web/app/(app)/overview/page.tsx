import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.overview") };
}

// TODO(stage2): replace with the real overview feature.
export default function Page() {
  return <BeingBuilt navKey="overview" icon={LayoutDashboard} descriptionKey="placeholder.overview" />;
}
