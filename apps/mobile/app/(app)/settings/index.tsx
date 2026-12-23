/** Settings (mirrors the web sections) + appearance/theme synced to user_preferences. */
import type { ThemePreference } from "@syllo/types";
import Constants from "expo-constants";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Bell, CalendarDays, CreditCard, ChevronRight, GraduationCap, LayoutGrid, LogOut, Shield, SlidersHorizontal, TriangleExclamationPoint, User } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { Button, Card, Checkbox, SegmentedControl, Text, useToast } from "@/components/ui";
import { signOut } from "@/lib/auth/actions";
import { useBilling } from "@/lib/billing/BillingProvider";
import { useAuth } from "@/lib/auth/AuthProvider";
import { clearCachedProfile } from "@/lib/auth/profile";
import { usePreferences } from "@/lib/data/hooks";
import { savePreference } from "@/lib/preferences";
import { env } from "@/lib/env";
import { useI18n, type Locale } from "@/lib/i18n";
import { useSyncEngine, useSyncStatus } from "@/lib/offline/OfflineProvider";
import { getSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

function Row({ icon: Icon, label, hint, onPress }: { icon: typeof User; label: string; hint?: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
      <Icon size={20} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text variant="callout">{label}</Text>
        {hint ? <Text variant="caption" tone="muted">{hint}</Text> : null}
      </View>
      <ChevronRight size={18} color={colors.textSubtle} />
    </Pressable>
  );
}

export default function Settings() {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference, setAppReducedMotion } = useTheme();
  const { user, profile } = useAuth();
  const prefs = usePreferences();
  const billing = useBilling();
  const engine = useSyncEngine();
  const sync = useSyncStatus();
  const toast = useToast();
  const [busy, setBusy] = useState<"local" | "global" | null>(null);
  const failed = () => toast.show({ message: t("onboarding.saveFailed"), tone: "error" });

  const doSignOut = async (scope: "local" | "global") => {
    setBusy(scope);
    try {
      await engine?.clearLocalData({ includeUnsynced: true });
      if (user) await clearCachedProfile(user.id);
      const res = await signOut(scope);
      if (!res.ok) toast.show({ message: t(res.error), tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const confirmSignOut = (scope: "local" | "global") => {
    const unsynced = sync.pendingCount + sync.conflictCount + sync.failedCount;
    if (!unsynced) return void doSignOut(scope);
    Alert.alert(t("settings.signOutPendingTitle"), t("settings.signOutPendingBody", { count: unsynced }), [
      { text: t("common.actions.cancel"), style: "cancel" },
      { text: t("settings.signOutAnyway"), style: "destructive", onPress: () => void doSignOut(scope) },
    ]);
  };

  return (
    <Screen edgeTop={false}>
      <Card style={{ gap: 4 }}>
        <Text variant="bodyStrong">{profile?.preferred_name ?? user?.email}</Text>
        {user?.email ? <Text variant="footnote" tone="muted">{t("settings.signedInAs", { email: user.email })}</Text> : null}
        {profile?.is_demo ? <Text variant="footnote" tone="warning">{t("settings.demo")}</Text> : null}
        <SyncStatusPill />
      </Card>
      {sync.conflictCount + sync.failedCount > 0 ? (
        <Card style={{ paddingVertical: 0 }}>
          <Row icon={TriangleExclamationPoint} label={t("mobile.conflicts.title")} hint={t("sync.conflict")} onPress={() => router.push("/settings/conflicts")} />
        </Card>
      ) : null}
      <Card style={{ paddingVertical: 0 }}>
        <Row icon={User} label={t("settings.sections.account")} onPress={() => router.push("/settings/account")} />
        <Row icon={GraduationCap} label={t("settings.sections.academic")} hint={t("settings.academic.subjects")} onPress={() => router.push("/settings/school")} />
        <Row icon={SlidersHorizontal} label={t("settings.sections.planning")} onPress={() => router.push("/settings/planning")} />
        <Row icon={CalendarDays} label={t("settings.sections.integrations")} hint={t("settings.integrations.deviceCalendar.name")} onPress={() => router.push("/settings/calendar")} />
        <Row icon={Bell} label={t("settings.sections.notifications")} onPress={() => router.push("/settings/notifications")} />
        <Row icon={LayoutGrid} label={t("mobile.widgets.title")} onPress={() => router.push("/settings/widgets")} />
        <Row icon={CreditCard} label={t("settings.sections.subscription")} hint={billing.status ? t(billing.status.plan === "pro" ? "subscription.plans.pro.name" : "subscription.plans.free.name") : undefined} onPress={() => router.push("/settings/subscription")} />
        <Row icon={Shield} label={t("settings.sections.privacy")} onPress={() => router.push("/settings/privacy")} />
      </Card>
      <Card style={{ gap: 12 }}>
        <Text variant="h4">{t("settings.sections.appearance")}</Text>
        <SegmentedControl<ThemePreference>
          value={preference}
          onChange={(p) => {
            setPreference(p);
            void savePreference({ theme: p }, failed);
          }}
          accessibilityLabel={t("settings.appearance.theme")}
          options={[
            { value: "system", label: t("settings.appearance.themes.system") },
            { value: "light", label: t("settings.appearance.themes.light") },
            { value: "dark", label: t("settings.appearance.themes.dark") },
          ]}
        />
        <Checkbox
          checked={prefs.data?.reduced_motion ?? false}
          onChange={(v) => {
            setAppReducedMotion(v);
            void savePreference({ reduced_motion: v }, failed);
          }}
          label={t("settings.appearance.reducedMotion")}
          celebrate={false}
        />
        <Text variant="h4">{t("settings.sections.languageRegion")}</Text>
        <SegmentedControl<Locale>
          value={locale}
          onChange={(l) => {
            setLocale(l);
            const db = getSupabase();
            if (db) void db.from("profiles").update({ locale: l }).not("user_id", "is", null).then(() => undefined);
          }}
          options={[{ value: "lv", label: t("settings.languageRegion.languages.lv") }, { value: "en", label: t("settings.languageRegion.languages.en") }]}
        />
        <Text variant="caption" tone="muted">{t("settings.languageRegion.timezone")}: {profile?.timezone ?? "Europe/Riga"}</Text>
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("settings.sections.support")}</Text>
        {env.marketingUrl ? (
          <View style={{ flexDirection: "row", gap: 16 }}>
            <Text variant="callout" tone="primary" onPress={() => void WebBrowser.openBrowserAsync(`${env.marketingUrl}/${locale}/terms`)}>{t("settings.support.terms")}</Text>
            <Text variant="callout" tone="primary" onPress={() => void WebBrowser.openBrowserAsync(`${env.marketingUrl}/${locale}/privacy`)}>{t("settings.support.privacyPolicy")}</Text>
          </View>
        ) : null}
        <Text variant="caption" tone="subtle">{t("settings.support.version", { version: Constants.expoConfig?.version ?? "—" })}</Text>
      </Card>
      <View style={{ gap: 8, borderRadius: radii.lg }}>
        <Button title={t("settings.account.signOut")} icon={LogOut} variant="secondary" loading={busy === "local"} disabled={busy !== null} onPress={() => confirmSignOut("local")} fullWidth />
        <Button title={t("settings.account.signOutEverywhere")} variant="ghost" loading={busy === "global"} disabled={busy !== null} onPress={() => confirmSignOut("global")} />
      </View>
    </Screen>
  );
}
