import type { ThemePreference } from "@syllo/types";
import Constants from "expo-constants";
import { LogOut } from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { Button, Card, SegmentedControl, Text, useToast } from "@/components/ui";
import { signOut } from "@/lib/auth/actions";
import { useAuth } from "@/lib/auth/AuthProvider";
import { clearCachedProfile } from "@/lib/auth/profile";
import { useI18n, type Locale } from "@/lib/i18n";
import { useSyncEngine, useSyncStatus } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text variant="overline" tone="muted" style={{ textTransform: "uppercase", paddingHorizontal: 4 }}>
        {title}
      </Text>
      <Card style={{ gap: 12 }}>{children}</Card>
    </View>
  );
}

export default function Settings() {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useTheme();
  const { user, profile } = useAuth();
  const engine = useSyncEngine();
  const sync = useSyncStatus();
  const toast = useToast();
  const [busy, setBusy] = useState<"local" | "global" | null>(null);

  const doSignOut = async (scope: "local" | "global") => {
    setBusy(scope);
    try {
      // Privacy: remove this student's cached data from the device.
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
    if (unsynced === 0) {
      void doSignOut(scope);
      return;
    }
    Alert.alert(t("settings.signOutPendingTitle"), t("settings.signOutPendingBody", { count: unsynced }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("settings.signOutAnyway"), style: "destructive", onPress: () => void doSignOut(scope) },
    ]);
  };

  return (
    <Screen edgeTop={false}>
      <Section title={t("settings.appearance")}>
        <SegmentedControl<ThemePreference>
          value={preference}
          onChange={setPreference}
          accessibilityLabel={t("settings.appearance")}
          options={[
            { value: "system", label: t("theme.system") },
            { value: "light", label: t("theme.light") },
            { value: "dark", label: t("theme.dark") },
          ]}
        />
      </Section>
      <Section title={t("settings.language")}>
        <SegmentedControl<Locale>
          value={locale}
          onChange={setLocale}
          accessibilityLabel={t("settings.language")}
          options={[
            { value: "lv", label: t("language.lv") },
            { value: "en", label: t("language.en") },
          ]}
        />
      </Section>
      <Section title={t("settings.sync")}>
        <SyncStatusPill />
        {sync.lastError ? (
          <Text variant="footnote" tone="muted">
            {sync.lastError}
          </Text>
        ) : null}
      </Section>
      <Section title={t("settings.account")}>
        {profile?.preferred_name ? <Text variant="bodyStrong">{profile.preferred_name}</Text> : null}
        {user?.email ? (
          <Text variant="footnote" tone="muted">
            {t("settings.signedInAs", { email: user.email })}
          </Text>
        ) : null}
        {profile?.is_demo ? (
          <Text variant="footnote" tone="warning">
            {t("settings.demo")}
          </Text>
        ) : null}
        <Button title={t("settings.signOut")} icon={LogOut} variant="secondary" loading={busy === "local"} disabled={busy !== null} onPress={() => confirmSignOut("local")} fullWidth />
        <Button title={t("settings.signOutEverywhere")} variant="ghost" loading={busy === "global"} disabled={busy !== null} onPress={() => confirmSignOut("global")} />
      </Section>
      <Text variant="caption" tone="subtle" align="center">
        {t("settings.version", { version: Constants.expoConfig?.version ?? "—" })}
      </Text>
    </Screen>
  );
}
