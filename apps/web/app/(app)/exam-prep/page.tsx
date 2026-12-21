import type { Metadata } from "next";
import { GraduationCap } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.examPrep") };
}

// TODO(stage2): replace with the real examPrep feature.
export default function Page() {
  return <BeingBuilt navKey="examPrep" icon={GraduationCap} descriptionKey="placeholder.examPrep" />;
}
