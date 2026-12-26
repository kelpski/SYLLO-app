/**
 * Werloo Pro paywall: RevenueCat offering (monthly / yearly with the computed saving), purchase,
 * restore and store management, with the subscription disclosures the stores require. Access is
 * granted from the server's billing status (refreshed after purchase), never from the client.
 */
import { Stack, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Check, Sparkles } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import type { PurchasesPackage } from "react-native-purchases";

import { Screen } from "@/components/layout/Screen";
import { Button, Card, EmptyState, Text, useToast } from "@/components/ui";
import { useBilling } from "@/lib/billing/BillingProvider";
import { pickPackages, yearlySavingPercent } from "@/lib/billing/plans";
import { hasProEntitlement, loadOffering, manageInStore, purchase, restore, storeAvailability } from "@/lib/billing/revenuecat";
import { env } from "@/lib/env";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";
import { errorMessage } from "@syllo/utils";

/** Premium, in order of value (never "unlimited"); limits mirror docs/architecture/billing.md. */
const FEATURES = ["widgets", "assistant", "imports", "study", "planning"] as const;

export default function Paywall() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const toast = useToast();
  const billing = useBilling();
  const availability = storeAvailability();
  const [state, setState] = useState<{ loading: boolean; packages: PurchasesPackage[]; error: string | null }>({ loading: availability === "available", packages: [], error: null });
  const [selected, setSelected] = useState<"monthly" | "yearly">("yearly");
  const [busy, setBusy] = useState<"buy" | "restore" | null>(null);

  useEffect(() => {
    if (availability !== "available") return;
    let alive = true;
    loadOffering()
      .then((o) => alive && setState({ loading: false, packages: o?.availablePackages ?? [], error: null }))
      .catch((e: unknown) => alive && setState({ loading: false, packages: [], error: errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, [availability]);

  const { monthly, yearly } = pickPackages(state.packages);
  const saving = monthly && yearly ? yearlySavingPercent(monthly.product.price, yearly.product.price) : null;
  const chosen = selected === "yearly" ? (yearly ?? monthly) : (monthly ?? yearly);
  const isPro = billing.status?.plan === "pro";

  const afterStore = async (pro: boolean) => {
    if (pro) {
      billing.setPendingPro(true);
      haptics.success();
    }
    await billing.refresh(); // server truth (webhook may take a moment)
  };

  const buy = async () => {
    if (!chosen) return;
    setBusy("buy");
    const r = await purchase(chosen);
    setBusy(null);
    if (r.ok) {
      await afterStore(hasProEntitlement(r.info));
      toast.show({ message: t("mobile.billing.thanks"), tone: "success" });
      router.back();
    } else if (!r.cancelled) toast.show({ message: t("mobile.billing.purchaseFailed"), tone: "error" });
  };

  const doRestore = async () => {
    setBusy("restore");
    try {
      const info = await restore();
      await afterStore(hasProEntitlement(info));
      toast.show({ message: hasProEntitlement(info) ? t("mobile.billing.restored") : t("mobile.billing.nothingToRestore") });
    } catch {
      toast.show({ message: t("mobile.billing.purchaseFailed"), tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  const open = (path: "terms" | "privacy") => void WebBrowser.openBrowserAsync(`${env.marketingUrl}/${locale}/${path}`);
  const store = Platform.OS === "ios" ? "App Store" : "Google Play";

  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t("subscription.plans.pro.name") }} />
      <View style={{ alignItems: "center", gap: 8, paddingTop: 8 }}>
        <Sparkles size={32} color={colors.primary} />
        <Text variant="title2" align="center">{t("subscription.plans.pro.name")}</Text>
        <Text variant="body" tone="muted" align="center">{t("subscription.plans.pro.description")}</Text>
      </View>
      <Card style={{ gap: 10 }}>
        {FEATURES.map((f) => (
          <View key={f} style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Check size={18} color={colors.success} />
            <Text variant="body" style={{ flex: 1 }}>{t(`mobile.paywall.features.${f}`)}</Text>
          </View>
        ))}
        <Text variant="caption" tone="subtle">{t("mobile.billing.aiFairUse")}</Text>
        <Text variant="caption" tone="subtle">{t("mobile.billing.freeKeeps")}</Text>
      </Card>

      {isPro ? (
        <Card style={{ gap: 8 }}>
          <Text variant="bodyStrong">{t("subscription.current")}: {t("subscription.plans.pro.name")}</Text>
          <Button title={t("subscription.manage")} variant="secondary" onPress={() => router.push("/settings/subscription")} />
        </Card>
      ) : availability !== "available" ? (
        <EmptyState icon={Sparkles} tone="warning" title={t("mobile.billing.notConfiguredTitle")} body={t(availability === "unavailable" ? "mobile.billing.unavailableBody" : "mobile.billing.notConfiguredBody")} />
      ) : state.loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : !monthly && !yearly ? (
        <EmptyState icon={Sparkles} tone="warning" title={t("mobile.billing.noOfferingsTitle")} body={state.error ?? t("mobile.billing.noOfferingsBody")} />
      ) : (
        <>
          <View style={{ gap: 10 }}>
            {([["yearly", yearly], ["monthly", monthly]] as const).map(([k, pkg]) =>
              pkg ? (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: selected === k }}
                  onPress={() => setSelected(k)}
                  style={{ padding: 16, borderRadius: radii.lg, borderWidth: 2, borderColor: selected === k ? colors.primary : colors.border, backgroundColor: colors.card, gap: 4 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text variant="bodyStrong" style={{ flex: 1 }}>
                      {t(k === "yearly" ? "subscription.plans.pro.yearly" : "subscription.plans.pro.monthly", { price: pkg.product.priceString })}
                    </Text>
                    {k === "yearly" && saving ? (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: colors.successSoft }}>
                        <Text variant="caption" style={{ color: colors.successText }}>{t("subscription.plans.pro.yearlySavings", { percent: `${saving}%` })}</Text>
                      </View>
                    ) : null}
                  </View>
                  {pkg.product.introPrice ? <Text variant="footnote" tone="muted">{pkg.product.introPrice.priceString} · {pkg.product.introPrice.periodNumberOfUnits} {pkg.product.introPrice.periodUnit.toLowerCase()}</Text> : null}
                </Pressable>
              ) : null,
            )}
          </View>
          <Button title={t("subscription.upgrade")} loading={busy === "buy"} disabled={!chosen || busy !== null} onPress={() => void buy()} fullWidth haptic="press" />
          {chosen ? (
            <Text variant="caption" tone="muted">
              {t("mobile.billing.disclosure", {
                price: chosen.product.priceString,
                period: t(chosen.packageType === "ANNUAL" ? "mobile.billing.periodYear" : "mobile.billing.periodMonth"),
                store,
              })}
            </Text>
          ) : null}
        </>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, justifyContent: "center" }}>
        {availability === "available" ? <Text variant="callout" tone="primary" onPress={() => void doRestore()}>{busy === "restore" ? t("common.states.loading") : t("subscription.restore")}</Text> : null}
        <Text variant="callout" tone="primary" onPress={() => void manageInStore()}>{t("subscription.manage")}</Text>
        <Text variant="callout" tone="primary" onPress={() => open("terms")}>{t("settings.support.terms")}</Text>
        <Text variant="callout" tone="primary" onPress={() => open("privacy")}>{t("settings.support.privacyPolicy")}</Text>
      </View>
    </Screen>
  );
}
