import { Stack } from "expo-router";

import { AppServices } from "@/components/AppServices";
import { UpgradeSheet } from "@/components/billing/UpgradeSheet";
import { BillingProvider } from "@/lib/billing/BillingProvider";
import { QuickAddProvider } from "@/components/quick-add/QuickAddProvider";
import { FocusTimerProvider } from "@/lib/focus";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export const unstable_settings = { initialRouteName: "(tabs)" };

export default function AppLayout() {
  const { colors, reducedMotion } = useTheme();
  const t = useT();
  const header = (title: string) => ({
    title,
    headerShown: true,
    headerStyle: { backgroundColor: colors.background },
    headerTintColor: colors.text,
    headerShadowVisible: false,
    headerTitleStyle: { fontFamily: "Inter_600SemiBold" },
  });
  return (
    <BillingProvider>
    <FocusTimerProvider>
      <QuickAddProvider>
        <AppServices />
        <UpgradeSheet />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: reducedMotion ? "none" : "default" }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="tasks/[id]" options={header(t("nav.tasks"))} />
          <Stack.Screen name="focus" options={{ ...header(t("focus.title")), presentation: "fullScreenModal" }} />
          <Stack.Screen name="notifications" options={header(t("notifications.title"))} />
          <Stack.Screen name="calendar/new" options={{ ...header(t("calendar.actions.addEvent")), presentation: "modal" }} />
          <Stack.Screen name="import/index" options={header(t("nav.import"))} />
          <Stack.Screen name="import/[id]" options={header(t("nav.import"))} />
          <Stack.Screen name="paywall" options={{ ...header(t("subscription.plans.pro.name")), presentation: "modal" }} />
        </Stack>
      </QuickAddProvider>
    </FocusTimerProvider>
    </BillingProvider>
  );
}
