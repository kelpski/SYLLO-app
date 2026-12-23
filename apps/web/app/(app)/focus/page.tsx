import type { Metadata } from "next";
import { Suspense } from "react";
import PageSkeleton from "@/components/page-skeleton";
import { FocusMode } from "@/components/study/focus-mode";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("focus.title") };
}

export default function FocusPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FocusMode />
    </Suspense>
  );
}
