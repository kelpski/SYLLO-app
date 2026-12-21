import { ListChecks, Plus } from "lucide-react-native";

import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { useQuickAdd } from "@/components/quick-add/QuickAddProvider";
import { TaskRow } from "@/components/tasks/TaskRow";
import { Card, EmptyState, OfflineBanner, SkeletonCard } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useLocalTasks } from "@/lib/tasks/localTasks";

export default function Tasks() {
  const t = useT();
  const { open } = useQuickAdd();
  const { tasks, loading, reload } = useLocalTasks();
  return (
    <Screen withTabBar onRefresh={() => void reload()} refreshing={false}>
      <ScreenHeader title={t("tasks.title")} right={<SyncStatusPill />} />
      <OfflineBanner />
      {loading ? (
        <>
          <SkeletonCard />
          <SkeletonCard />
        </>
      ) : tasks.length === 0 ? (
        <EmptyState icon={ListChecks} title={t("tasks.empty.title")} body={t("tasks.empty.body")} action={{ label: t("home.empty.cta"), onPress: open, icon: Plus }} />
      ) : (
        <Card style={{ paddingVertical: 4 }}>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
