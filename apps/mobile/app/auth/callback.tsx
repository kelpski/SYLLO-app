/**
 * Deep-link target: werloo://auth/callback?code=…  (OAuth, email confirmation, password reset).
 */
import { router, useGlobalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { Button, ErrorState, Text } from "@/components/ui";
import { completeAuthFromUrl } from "@/lib/auth/actions";
import { safeAppPath } from "@/lib/deepLinks";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

function toQuery(params: Record<string, string | string[] | undefined>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? (v[0] ?? "") : (v as string))}`)
    .join("&");
}

export default function AuthCallback() {
  const t = useT();
  const { colors } = useTheme();
  const { setRecovery, status } = useAuth();
  const params = useGlobalSearchParams();
  const url = Linking.useLinkingURL();
  const [error, setError] = useState<AuthErrorKey | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Prefer the raw URL (keeps the #fragment used by implicit-flow links).
    const source = url && url.includes("auth/callback") ? url : `werloo://auth/callback?${toQuery(params)}`;
    void completeAuthFromUrl(source).then((res) => {
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.recovery) setRecovery(true);
      // `next` is attacker-controllable (it travels in the email link): only safe in-app paths.
      const next = typeof params.next === "string" && params.next !== "reset" ? safeAppPath(params.next, "/") : "/";
      router.replace((res.recovery ? "/reset-password" : next) as never);
    });
  }, [url, params, setRecovery]);

  if (error) {
    return (
      <Screen>
        <ErrorState
          title={t("auth.callback.failed")}
          message={t(error)}
          secondaryAction={{ label: t("auth.verify.back"), onPress: () => router.replace(status === "signed_in" ? "/" : "/sign-in") }}
        />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: colors.background }}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text variant="callout" tone="muted">
        {t("auth.callback.working")}
      </Text>
      {status === "signed_in" ? <Button title={t("common.continue")} variant="ghost" onPress={() => router.replace("/")} /> : null}
    </View>
  );
}
