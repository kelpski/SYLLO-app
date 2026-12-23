/** Calm upgrade sheet shown when a Pro-only action is attempted (or the server says so). */
import { router } from "expo-router";
import { Sparkles } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { View } from "react-native";

import { Button, Sheet, Text, type SheetRef } from "@/components/ui";
import { useBilling } from "@/lib/billing/BillingProvider";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export function UpgradeSheet() {
  const t = useT();
  const { colors } = useTheme();
  const { upgradeRequest, pendingPro } = useBilling();
  const sheet = useRef<SheetRef>(null);

  useEffect(() => {
    if (upgradeRequest) sheet.current?.present();
  }, [upgradeRequest]);

  return (
    <Sheet ref={sheet} accessibilityLabel={t("subscription.restricted")}>
      <View style={{ gap: 12 }}>
        <Sparkles size={26} color={colors.primary} />
        <Text variant="title3">{t("subscription.restricted")}</Text>
        <Text variant="body" tone="muted">{pendingPro ? t("mobile.billing.pending") : t("mobile.billing.upgradeBody")}</Text>
        <Button
          title={t("subscription.upgrade")}
          onPress={() => {
            sheet.current?.dismiss();
            router.push("/paywall");
          }}
          fullWidth
        />
        <Button title={t("mobile.billing.notNow")} variant="ghost" onPress={() => sheet.current?.dismiss()} />
      </View>
    </Sheet>
  );
}
