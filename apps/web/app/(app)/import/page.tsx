import type { Metadata } from "next";
import { ScanLine } from "lucide-react";
import { BeingBuilt } from "@/components/being-built";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("import.title") };
}

// TODO(stage2B): Smart Import (screenshots, photos, PDFs, pasted text, timetables, .ics) via @syllo/ai.
export default function ImportPage() {
  return <BeingBuilt navKey="import" icon={ScanLine} descriptionKey="placeholder.import" />;
}
