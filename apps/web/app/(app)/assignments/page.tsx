import type { Metadata } from "next";
import { ListChecks } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.assignments") };
}

// TODO(stage2): replace with the real assignments feature.
export default function Page() {
  return <BeingBuilt navKey="assignments" icon={ListChecks} descriptionKey="placeholder.assignments" />;
}
