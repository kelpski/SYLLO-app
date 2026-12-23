import { router } from "expo-router";
import { View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { CalendarStep } from "@/components/onboarding/Steps";
import { Card, Text } from "@/components/ui";
import { useT } from "@/lib/i18n";

const PROVIDERS = [
  { key: "eklase", status: "unavailable", hint: "settings.integrations.eklase.unavailable" },
  { key: "googleCalendar", status: "requires_configuration", hint: "settings.integrations.googleCalendar.description" },
  { key: "outlook", status: "requires_configuration", hint: "settings.integrations.outlook.description" },
] as const;

export default function CalendarSettings() {
  const t = useT();
  return (
    <Screen edgeTop={false}>
      <Card style={{ gap: 10 }}>
        {PROVIDERS.map((p) => (
          <View key={p.key} style={{ gap: 2 }}>
            <Text variant="bodyStrong">{t(`settings.integrations.${p.key}.name`)} · {t(`settings.integrations.status.${p.status}`)}</Text>
            <Text variant="footnote" tone="muted">{t(p.hint)}</Text>
          </View>
        ))}
        <Text variant="caption" tone="subtle">{t("mobile.integrations.webSetup")}</Text>
      </Card>
      <CalendarStep onNext={() => router.back()} />
    </Screen>
  );
}
