import { Link, Stack } from "expo-router";
import { Compass } from "lucide-react-native";

import { Screen } from "@/components/layout/Screen";
import { EmptyState, Text } from "@/components/ui";
import { useT } from "@/lib/i18n";

export default function NotFound() {
  const t = useT();
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <EmptyState icon={Compass} title={t("common.somethingWrong")} />
      <Link href="/" replace style={{ alignSelf: "center" }}>
        <Text variant="bodyStrong" tone="primary">
          {t("common.back")}
        </Text>
      </Link>
    </Screen>
  );
}
