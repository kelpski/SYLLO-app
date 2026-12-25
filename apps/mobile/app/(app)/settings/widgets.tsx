/** Widget gallery with install steps. Honest: widgets refresh when Werloo updates them, not live. */
import { CalendarClock, Gauge, LayoutGrid, Lightbulb, ListChecks, ChartColumn, Timer, type LucideIcon } from "lucide-react-native";
import { router } from "expo-router";
import { Lock } from "lucide-react-native";
import { Platform, Pressable, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { Button, Card, Checkbox, Text, useToast } from "@/components/ui";
import { usePreferences } from "@/lib/data/hooks";
import { useBilling } from "@/lib/billing/BillingProvider";
import { widgetsAllowed } from "@/lib/billing/plans";
import { env } from "@/lib/env";
import { useT } from "@/lib/i18n";
import { savePreference } from "@/lib/preferences";
import { useTheme } from "@/lib/theme/ThemeProvider";

const GALLERY: { id: string; icon: LucideIcon; ios: string; android: string | null }[] = [
  { id: "today", icon: LayoutGrid, ios: "S · M · L", android: "2×2" },
  { id: "nextLesson", icon: CalendarClock, ios: "Lock Screen", android: null },
  { id: "deadlines", icon: ListChecks, ios: "M · L · Lock Screen", android: "4×2" },
  { id: "progress", icon: Gauge, ios: "S · Lock Screen", android: "2×2" },
  { id: "recommendation", icon: Lightbulb, ios: "S · M", android: null },
  { id: "workload", icon: ChartColumn, ios: "M", android: null },
  { id: "focus", icon: Timer, ios: "S", android: "2×2" },
];

export default function Widgets() {
  const t = useT();
  const toast = useToast();
  const { colors } = useTheme();
  const prefs = usePreferences();
  const billing = useBilling();
  // ALL widgets are Premium; free students see every widget locked with an upgrade action.
  const pro = widgetsAllowed(billing.status) || billing.gateFor("widgets") === "allowed";
  const ios = Platform.OS === "ios";
  return (
    <Screen edgeTop={false}>
      {!env.widgetsEnabled ? (
        <Card style={{ backgroundColor: colors.warningSoft }}>
          <Text variant="footnote" style={{ color: colors.warningText }}>{t("mobile.widgets.notInBuild")}</Text>
        </Card>
      ) : null}
      {!pro ? (
        <Card style={{ gap: 8 }}>
          <Text variant="bodyStrong">{t("mobile.widgets.premiumTitle")}</Text>
          <Text variant="footnote" tone="muted">{t("mobile.widgets.premiumBody")}</Text>
          <Button title={t("subscription.upgrade")} size="sm" onPress={() => router.push("/paywall")} />
        </Card>
      ) : null}
      <Card style={{ gap: 6 }}>
        <Text variant="h4">{t("mobile.widgets.howTo")}</Text>
        <Text variant="body" tone="muted">{t(ios ? "mobile.widgets.stepsIos" : "mobile.widgets.stepsAndroid")}</Text>
        <Text variant="caption" tone="subtle">{t("mobile.widgets.refreshNote")}</Text>
      </Card>
      {GALLERY.filter((g) => ios || g.android).map((g) => (
        <Pressable key={g.id} accessibilityRole="button" disabled={pro} onPress={() => router.push("/paywall")} accessibilityHint={pro ? undefined : t("subscription.upgrade")}>
        <Card style={{ flexDirection: "row", gap: 12, alignItems: "center", opacity: pro ? 1 : 0.75 }}>
          <g.icon size={22} color={colors.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">{t(`mobile.widgets.items.${g.id}.name`)}</Text>
            <Text variant="footnote" tone="muted">{t(`mobile.widgets.items.${g.id}.description`)}</Text>
            <Text variant="caption" tone="subtle">{ios ? g.ios : g.android}</Text>
          </View>
          {!pro ? (
            <View style={{ alignItems: "center", gap: 2 }}>
              <Lock size={16} color={colors.primary} />
              <Text variant="caption" tone="primary">{t("mobile.billing.premiumBadge")}</Text>
            </View>
          ) : null}
        </Card>
        </Pressable>
      ))}
      <Card style={{ gap: 6 }}>
        <Checkbox
          checked={prefs.data?.hide_sensitive_widgets ?? false}
          onChange={(v) => void savePreference({ hide_sensitive_widgets: v }, () => toast.show({ message: t("onboarding.saveFailed"), tone: "error" }))}
          label={t("privacy.widgets.hideSensitive")}
          celebrate={false}
        />
        <Text variant="caption" tone="subtle">{t("privacy.widgets.hideSensitiveHint")}</Text>
      </Card>
      {ios ? <Text variant="caption" tone="subtle">{t("mobile.widgets.interactiveNote")}</Text> : null}
    </Screen>
  );
}
