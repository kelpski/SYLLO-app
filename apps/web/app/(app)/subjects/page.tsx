import type { Metadata } from "next";
import { SubjectsManager } from "@/components/subjects/subjects-manager";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.subjects") };
}

export default function SubjectsPage() {
  return <SubjectsManager />;
}
