import { ChartColumn } from "lucide-react-native";

import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { EmptyState } from "@/components/ui";
import { useT } from "@/lib/i18n";

// TODO(stage2): workload forecast, completion trends, focus time from `@syllo/planning-engine`.
export default function Insights() {
  const t = useT();
  return (
    <Screen withTabBar>
      <ScreenHeader title={t("insights.title")} />
      <EmptyState icon={ChartColumn} title={t("insights.empty.title")} body={t("insights.empty.body")} />
    </Screen>
  );
}
