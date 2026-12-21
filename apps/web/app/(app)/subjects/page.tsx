import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.subjects") };
}

// TODO(stage2): replace with the real subjects feature.
export default function Page() {
  return <BeingBuilt navKey="subjects" icon={BookOpen} descriptionKey="placeholder.subjects" />;
}
