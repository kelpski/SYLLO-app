import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.calendar") };
}

// TODO(stage2): replace with the real calendar feature.
export default function Page() {
  return <BeingBuilt navKey="calendar" icon={CalendarDays} descriptionKey="placeholder.calendar" />;
}
