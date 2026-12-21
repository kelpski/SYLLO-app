import { Stack } from "expo-router";

import { QuickAddProvider } from "@/components/quick-add/QuickAddProvider";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export const unstable_settings = { initialRouteName: "(tabs)" };

export default function AppLayout() {
  const { colors, reducedMotion } = useTheme();
  const t = useT();
  return (
    <QuickAddProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: reducedMotion ? "none" : "default",
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="settings"
          options={{
            headerShown: true,
            title: t("settings.title"),
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerShadowVisible: false,
            headerTitleStyle: { fontFamily: "Inter_600SemiBold" },
          }}
        />
      </Stack>
    </QuickAddProvider>
  );
}
