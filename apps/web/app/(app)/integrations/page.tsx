import type { Metadata } from "next";
import { Plug } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.integrations") };
}

// TODO(stage2): replace with the real integrations feature.
export default function Page() {
  return <BeingBuilt navKey="integrations" icon={Plug} descriptionKey="placeholder.integrations" />;
}
