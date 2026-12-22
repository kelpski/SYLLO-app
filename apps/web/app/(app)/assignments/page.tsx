import type { Metadata } from "next";
import { Suspense } from "react";
import PageSkeleton from "@/components/page-skeleton";
import { AssignmentsView } from "@/components/tasks/assignments-view";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("nav.assignments") };
}

export default function AssignmentsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AssignmentsView />
    </Suspense>
  );
}
