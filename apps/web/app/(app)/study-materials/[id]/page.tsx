import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DocumentWorkspace } from "@/components/study/document-workspace";
import PageSkeleton from "@/components/page-skeleton";
import { getST } from "@/lib/study/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const { st } = await getST();
  return { title: st("materials.title") };
}

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DocumentWorkspace id={id} />
    </Suspense>
  );
}
