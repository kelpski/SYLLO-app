import type { Metadata } from "next";
import { TaskDetailPage } from "@/components/tasks/task-detail-page";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("tasksPage.detailTitle") };
}

export default async function AssignmentPage({ params }: PageProps<"/assignments/[id]">) {
  const { id } = await params;
  return <TaskDetailPage id={id} />;
}
