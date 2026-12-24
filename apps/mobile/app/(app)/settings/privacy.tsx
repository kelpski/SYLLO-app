/** Privacy centre: AI switches, import retention, widget privacy, consents, export, delete. */
import { Download, Trash } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Platform, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, Checkbox, Input, Text, useToast } from "@/components/ui";
import { deleteAccount, exportAndShare } from "@/lib/account";
import { storeLabel } from "@/lib/accountFlags";
import { signOut } from "@/lib/auth/actions";
import { activeStoreSubscriptions, manageInStore } from "@/lib/billing/revenuecat";
import { usePreferences } from "@/lib/data/hooks";
import { useT } from "@/lib/i18n";
import { savePreference } from "@/lib/preferences";
import { getSupabase } from "@/lib/supabase";

export default function Privacy() {
  const t = useT();
  const toast = useToast();
  const prefs = usePreferences();
  const p = prefs.data;
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [storeSubs, setStoreSubs] = useState<string[]>([]);
  const [storeAck, setStoreAck] = useState(false);
  useEffect(() => {
    void activeStoreSubscriptions().then(setStoreSubs);
  }, []);
  const failed = () => toast.show({ message: t("onboarding.saveFailed"), tone: "error" });

  const consent = async (type: "analytics" | "marketing_emails", granted: boolean) => {
    const db = getSupabase();
    if (!db) return;
    const { error: e } = await db.from("consent_records").insert({ consent_type: type, granted, policy_version: "2026-12", source: "settings" });
    if (e) failed();
    else toast.show({ message: t("common.states.saved") });
  };

  return (
    <Screen edgeTop={false}>
      <Text variant="body" tone="muted">{t("privacy.subtitle")}</Text>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("privacy.ai.title")}</Text>
        <Checkbox checked={p?.ai_enabled ?? true} onChange={(v) => void savePreference({ ai_enabled: v }, failed)} label={t("privacy.ai.enabled")} celebrate={false} />
        <Text variant="caption" tone="subtle">{t("privacy.ai.enabledHint")}</Text>
        <Checkbox checked={p?.allow_ai_grades_context ?? false} onChange={(v) => void savePreference({ allow_ai_grades_context: v }, failed)} label={t("privacy.ai.grades")} celebrate={false} />
        <Text variant="caption" tone="subtle">{t("privacy.ai.gradesHint")}</Text>
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("privacy.imports.title")}</Text>
        <Checkbox checked={p?.retain_import_uploads ?? false} onChange={(v) => void savePreference({ retain_import_uploads: v }, failed)} label={t("privacy.imports.retain")} celebrate={false} />
        <Text variant="caption" tone="subtle">{t("privacy.imports.retainHint")}</Text>
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("privacy.widgets.title")}</Text>
        <Checkbox checked={p?.hide_sensitive_widgets ?? false} onChange={(v) => void savePreference({ hide_sensitive_widgets: v }, failed)} label={t("privacy.widgets.hideSensitive")} celebrate={false} />
        <Text variant="caption" tone="subtle">{t("privacy.widgets.hideSensitiveHint")}</Text>
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("privacy.consents.title")}</Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button title={t("privacy.consents.analytics")} size="sm" variant="secondary" onPress={() => void consent("analytics", true)} />
          <Button title={t("mobile.privacy.withdraw")} size="sm" variant="ghost" onPress={() => void consent("analytics", false)} />
        </View>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button title={t("privacy.consents.marketing")} size="sm" variant="secondary" onPress={() => void consent("marketing_emails", true)} />
          <Button title={t("mobile.privacy.withdraw")} size="sm" variant="ghost" onPress={() => void consent("marketing_emails", false)} />
        </View>
        <Text variant="caption" tone="subtle">{t("privacy.neverSell")}</Text>
      </Card>
      <Card style={{ gap: 10 }}>
        <Text variant="h4">{t("privacy.data.title")}</Text>
        <Text variant="footnote" tone="muted">{t("privacy.data.exportHint")}</Text>
        <Button
          title={t("privacy.data.export")}
          icon={Download}
          variant="secondary"
          loading={busy === "export"}
          onPress={() => {
            setBusy("export");
            setError(null);
            void exportAndShare().catch(setError).finally(() => setBusy(null));
          }}
        />
        {storeSubs.length ? (
          <View style={{ gap: 8, padding: 12, borderRadius: 12, backgroundColor: "#F5B9421F" }}>
            <Text variant="footnote">{t("mobile.privacy.storeWarning", { store: Platform.OS === "ios" ? "App Store" : "Google Play" })}</Text>
            <Button title={t("subscription.manage")} size="sm" variant="secondary" onPress={() => void manageInStore()} />
            <Checkbox checked={storeAck} onChange={setStoreAck} label={t("mobile.privacy.storeAck")} celebrate={false} />
          </View>
        ) : null}
        <Input label={t("mobile.privacy.typeDelete")} value={confirm} onChangeText={setConfirm} autoCapitalize="characters" />
        <Input label={t("auth.password")} value={password} onChangeText={setPassword} secureToggle hint={t("mobile.privacy.passwordHint")} />
        <Button
          title={t("privacy.data.delete")}
          icon={Trash}
          variant="danger"
          disabled={confirm !== "DELETE" || (storeSubs.length > 0 && !storeAck)}
          loading={busy === "delete"}
          onPress={() =>
            Alert.alert(t("privacy.data.delete"), t("mobile.privacy.deleteWarning"), [
              { text: t("common.actions.cancel"), style: "cancel" },
              {
                text: t("common.actions.delete"),
                style: "destructive",
                onPress: () => {
                  setBusy("delete");
                  setError(null);
                  void deleteAccount(password || undefined)
                    .then(async (r) => {
                      if (r.storeSubscription.active && !storeSubs.length) Alert.alert(t("privacy.data.delete"), t("mobile.privacy.storeWarning", { store: storeLabel(r.storeSubscription.stores, Platform.OS) }));
                      await signOut("local");
                    })
                    .catch(setError)
                    .finally(() => setBusy(null));
                },
              },
            ])
          }
        />
        {error ? <ApiStateNotice error={error} /> : null}
      </Card>
    </Screen>
  );
}
