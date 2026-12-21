import { Tabs } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";

import { TAB_BAR_HEIGHT, TabBar } from "@/components/navigation/TabBar";
import { QuickAddButton } from "@/components/quick-add/QuickAddButton";
import { useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function TabsLayout() {
  const t = useT();
  const { colors } = useTheme();
  const toast = useToast();

  // Toasts float above the tab bar while the tabs are visible.
  useEffect(() => {
    toast.setBottomOffset(TAB_BAR_HEIGHT + 8);
    return () => toast.setBottomOffset(0);
  }, [toast]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}
      >
        <Tabs.Screen name="index" options={{ title: t("tabs.home") }} />
        <Tabs.Screen name="calendar" options={{ title: t("tabs.calendar") }} />
        <Tabs.Screen name="assistant" options={{ title: t("tabs.assistant") }} />
        <Tabs.Screen name="tasks" options={{ title: t("tabs.tasks") }} />
        <Tabs.Screen name="insights" options={{ title: t("tabs.insights") }} />
      </Tabs>
      <QuickAddButton />
    </View>
  );
}
