import type { Metadata } from "next";
import { FolderOpen } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.materials") };
}

// TODO(stage2): replace with the real materials feature.
export default function Page() {
  return <BeingBuilt navKey="materials" icon={FolderOpen} descriptionKey="placeholder.materials" />;
}
