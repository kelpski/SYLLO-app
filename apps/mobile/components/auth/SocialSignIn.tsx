/**
 * Google + Apple sign-in. Availability comes from the Supabase project's auth settings, so a
 * provider that isn't configured shows an explanation instead of a button that fails.
 */
import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Button, Text } from "@/components/ui";
import {
  isNativeAppleSignInAvailable,
  signInWithAppleNative,
  signInWithOAuthBrowser,
} from "@/lib/auth/actions";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { fetchProviderAvailability, UNKNOWN_PROVIDERS, type ProviderAvailability } from "@/lib/auth/providers";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

function GoogleIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

export function SocialSignIn({ onError }: { onError: (key: AuthErrorKey | null) => void }) {
  const t = useT();
  const { colors, isDark } = useTheme();
  const [providers, setProviders] = useState<ProviderAvailability>(UNKNOWN_PROVIDERS);
  const [nativeApple, setNativeApple] = useState(false);
  const [busy, setBusy] = useState<"google" | "apple" | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    void fetchProviderAvailability(ctrl.signal).then(setProviders);
    void isNativeAppleSignInAvailable().then(setNativeApple);
    return () => ctrl.abort();
  }, []);

  const run = async (which: "google" | "apple") => {
    onError(null);
    setBusy(which);
    const res =
      which === "google" ? await signInWithOAuthBrowser("google") : nativeApple ? await signInWithAppleNative() : await signInWithOAuthBrowser("apple");
    setBusy(null);
    if (!res.ok && res.error !== "authError.cancelled") onError(res.error);
  };

  const unavailable = [!providers.google && "Google", !providers.apple && "Apple"].filter(Boolean) as string[];

  return (
    <View style={{ gap: 12 }}>
      {providers.google ? (
        <View>
          <Button
            title={t("auth.google")}
            variant="secondary"
            loading={busy === "google"}
            disabled={busy !== null}
            onPress={() => void run("google")}
            fullWidth
          />
          <View pointerEvents="none" style={{ position: "absolute", left: 18, top: 15 }}>
            {busy === "google" ? null : <GoogleIcon />}
          </View>
        </View>
      ) : null}
      {providers.apple ? (
        nativeApple ? (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={isDark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={radii.md}
            style={{ height: 48, opacity: busy ? 0.6 : 1 }}
            onPress={() => {
              if (!busy) void run("apple");
            }}
          />
        ) : Platform.OS !== "web" ? (
          <Button title={t("auth.apple")} variant="secondary" loading={busy === "apple"} disabled={busy !== null} onPress={() => void run("apple")} fullWidth />
        ) : null
      ) : null}
      {providers.known && unavailable.length > 0 ? (
        <Text variant="footnote" tone="subtle" align="center" style={{ color: colors.textSubtle }}>
          {t("auth.providerUnavailable", { provider: unavailable.join(" / ") })}
        </Text>
      ) : null}
    </View>
  );
}
