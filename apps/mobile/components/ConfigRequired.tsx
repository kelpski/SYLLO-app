import { Settings } from "lucide-react-native";
import { View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { Card, Text } from "@/components/ui";
import { getConfigIssues } from "@/lib/env";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

/** Honest "not configured" screen shown instead of sign-in when Supabase env vars are missing. */
export function ConfigRequired() {
  const t = useT();
  const { colors } = useTheme();
  const issues = getConfigIssues();
  return (
    <Screen>
      <View style={{ alignItems: "center", gap: 12, marginTop: 48 }}>
        <Settings size={36} color={colors.primary} strokeWidth={1.75} />
        <Text variant="title2" align="center">
          {t("config.title")}
        </Text>
        <Text variant="callout" tone="muted" align="center">
          {t("config.body")}
        </Text>
      </View>
      <Card style={{ gap: 12 }}>
        {issues.map((i) => (
          <View key={i.variable} style={{ gap: 2 }}>
            <Text variant="bodyStrong" selectable style={{ fontFamily: undefined }}>
              {i.variable}
            </Text>
            <Text variant="footnote" tone="muted">
              {i.reason}
            </Text>
          </View>
        ))}
      </Card>
      <Text variant="footnote" tone="subtle" align="center" selectable>
        {t("config.docs")}
      </Text>
    </Screen>
  );
}
