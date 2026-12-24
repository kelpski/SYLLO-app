"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@syllo/ui";
import { useT } from "@/lib/i18n/client";
import { TaskDetail } from "./task-detail";

export function TaskDetailPage({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/assignments" className="inline-flex items-center gap-1.5 text-small font-medium text-primary-text hover:underline">
        <ArrowLeft aria-hidden className="size-4" />
        {t("nav.assignments")}
      </Link>
      <Card>
        <TaskDetail taskId={id} standalone onDeleted={() => router.push("/assignments")} />
      </Card>
    </div>
  );
}
