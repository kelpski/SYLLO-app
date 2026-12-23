import type { Metadata } from "next";
import { GradesManager } from "@/components/study/grades-manager";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("grades.title") };
}

export default function GradesPage() {
  return <GradesManager />;
}
