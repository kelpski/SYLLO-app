import type { Metadata } from "next";
import { AnalyticsDashboard } from "@/components/study/analytics-dashboard";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("analytics.title") };
}

export default function AnalyticsPage() {
  return <AnalyticsDashboard />;
}
