import type { Metadata } from "next";
import { Suspense } from "react";
import PageSkeleton from "@/components/page-skeleton";
import { ExamPrepHub } from "@/components/study/exam-prep-hub";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("prep.title") };
}

export default function ExamPrepPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ExamPrepHub />
    </Suspense>
  );
}
