/** Subscription: plan, renewal, usage meters and payment states. Web (Stripe) plans are managed on the web. */
import { formatDate } from "@syllo/i18n";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Platform, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, SkeletonCard, Text, useToast } from "@/components/ui";
import { useBilling } from "@/lib/billing/BillingProvider";
import { billingState, isPremiumOnlyMeter, usageFraction, type UsageMeter } from "@/lib/billing/plans";
import { manageInStore, restore, storeAvailability } from "@/lib/billing/revenuecat";
import { env } from "@/lib/env";
import { useTimeZone } from "@/lib/data/hooks";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

function Meter({ label, m }: { label: string; m: UsageMeter }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const f = usageFraction(m);
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row" }}>
        <Text variant="callout" style={{ flex: 1 }}>{label}</Text>
        <Text variant="callout" tabular tone="muted">
          {m.limit == null ? t("mobile.billing.noLimitShown") : isPremiumOnlyMeter(m) ? t("mobile.billing.premiumOnly") : t(m.period === "month" ? "mobile.billing.remainingMonth" : m.period === "week" ? "mobile.billing.remainingWeek" : "mobile.billing.remainingDay", { remaining: m.remaining ?? 0, limit: m.limit })}
        </Text>
      </View>
      {f != null ? (
        <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(f * 100) }}>
          <View style={{ width: `${f * 100}%`, height: 6, borderRadius: 3, backgroundColor: f >= 0.9 ? colors.warning : colors.primary }} />
        </View>
      ) : null}
    </View>
  );
}

export default function Subscription() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { colors } = useTheme();
  const tz = useTimeZone();
  const { status, loading, error, refresh, pendingPro } = useBilling();
  if (loading && !status) return <Screen edgeTop={false}><SkeletonCard /></Screen>;
  if (!status) return <Screen edgeTop={false}><ApiStateNotice error={error} onRetry={() => void refresh()} /></Screen>;
  const state = billingState(status);
  const date = status.periodEnd ? formatDate(new Date(status.periodEnd), locale, { timeZone: tz, style: "long" }) : null;
  const web = status.provider === "stripe";

  return (
    <Screen edgeTop={false} onRefresh={() => void refresh()} refreshing={false}>
      <Card style={{ gap: 6 }}>
        <Text variant="overline" tone="muted">{t("subscription.current")}</Text>
        <Text variant="title3">{t(status.plan === "pro" ? "subscription.plans.pro.name" : "subscription.plans.free.name")}</Text>
        {status.status ? <Text variant="footnote" tone={state === "past_due" || state === "grace" ? "warning" : "muted"}>{t(`subscription.status.${status.status}`)}</Text> : null}
        {date && status.plan === "pro" ? <Text variant="footnote" tone="muted">{t(state === "cancelling" ? "subscription.endsOn" : "subscription.renews", { date })}</Text> : null}
        {status.provider ? <Text variant="caption" tone="subtle">{t(web ? "subscription.billedBy.stripe" : Platform.OS === "ios" ? "subscription.billedBy.app_store" : "subscription.billedBy.play_store")}</Text> : null}
        {pendingPro && status.plan !== "pro" ? <Text variant="footnote" tone="primary">{t("mobile.billing.pending")}</Text> : null}
      </Card>
      {state === "past_due" || state === "grace" ? (
        <Card style={{ backgroundColor: colors.warningSoft }}>
          <Text variant="footnote" style={{ color: colors.warningText }}>{t(state === "grace" ? "mobile.billing.graceBody" : "mobile.billing.pastDueBody")}</Text>
        </Card>
      ) : null}
      <Card style={{ gap: 12 }}>
        <Text variant="h4">{t("mobile.billing.usage")}</Text>
        <Meter label={t("mobile.billing.usageChat")} m={status.usage.chat} />
        <Meter label={t("mobile.billing.usageImports")} m={status.usage.imports} />
        <Meter label={t("mobile.billing.usageGenerations")} m={status.usage.generations} />
      </Card>
      <View style={{ gap: 8, borderRadius: radii.lg }}>
        {status.plan !== "pro" ? <Button title={t("subscription.upgrade")} onPress={() => router.push("/paywall")} fullWidth /> : null}
        {web ? (
          <>
            <Text variant="footnote" tone="muted">{t("mobile.billing.webManaged")}</Text>
            <Button title={t("subscription.manage")} variant="secondary" onPress={() => void WebBrowser.openBrowserAsync(`${env.apiUrl ?? env.marketingUrl}/settings/subscription`)} />
          </>
        ) : status.plan === "pro" ? (
          <Button title={t("subscription.manage")} variant="secondary" onPress={() => void manageInStore()} />
        ) : null}
        {storeAvailability() === "available" ? <Button title={t("subscription.restore")} variant="ghost" onPress={() =>
              void restore().then(
                () => refresh(),
                () => toast.show({ message: t("mobile.billing.purchaseFailed"), tone: "error" }),
              )
            } /> : null}
      </View>
    </Screen>
  );
}
