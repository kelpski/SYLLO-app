import { Stack } from "expo-router";

import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function SettingsLayout() {
  const t = useT();
  const { colors, reducedMotion } = useTheme();
  const opts = (title: string) => ({ title, headerShown: true, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false, headerTitleStyle: { fontFamily: "Inter_600SemiBold" } });
  return (
    <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background }, animation: reducedMotion ? "none" : "default" }}>
      <Stack.Screen name="index" options={opts(t("settings.title"))} />
      <Stack.Screen name="account" options={opts(t("settings.sections.account"))} />
      <Stack.Screen name="school" options={opts(t("settings.sections.academic"))} />
      <Stack.Screen name="planning" options={opts(t("settings.sections.planning"))} />
      <Stack.Screen name="calendar" options={opts(t("settings.integrations.deviceCalendar.name"))} />
      <Stack.Screen name="notifications" options={opts(t("settings.sections.notifications"))} />
      <Stack.Screen name="privacy" options={opts(t("privacy.title"))} />
      <Stack.Screen name="subscription" options={opts(t("subscription.title"))} />
      <Stack.Screen name="widgets" options={opts(t("mobile.widgets.title"))} />
      <Stack.Screen name="conflicts" options={opts(t("mobile.conflicts.title"))} />
    </Stack>
  );
}
