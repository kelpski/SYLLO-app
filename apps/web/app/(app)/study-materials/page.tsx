import type { Metadata } from "next";
import { MaterialsLibrary } from "@/components/study/materials-library";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("materials.title") };
}

export default function StudyMaterialsPage() {
  return <MaterialsLibrary />;
}
