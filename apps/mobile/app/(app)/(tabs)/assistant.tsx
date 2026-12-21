import { Settings, Sparkles } from "lucide-react-native";

import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { EmptyState } from "@/components/ui";
import { isApiConfigured } from "@/lib/env";
import { useT } from "@/lib/i18n";

// TODO(stage2): streaming chat against `/api/v1/ai/*` with tool confirmations.
export default function Assistant() {
  const t = useT();
  return (
    <Screen withTabBar>
      <ScreenHeader title={t("assistant.title")} />
      {isApiConfigured ? (
        <EmptyState icon={Sparkles} title={t("assistant.notYet.title")} body={t("assistant.notYet.body")} />
      ) : (
        <EmptyState icon={Settings} tone="warning" title={t("assistant.requiresConfig.title")} body={t("assistant.requiresConfig.body")} />
      )}
    </Screen>
  );
}
