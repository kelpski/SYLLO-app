import { Link, router } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, TextInput, View } from "react-native";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { SocialSignIn } from "@/components/auth/SocialSignIn";
import { Button, Input, Text } from "@/components/ui";
import { signInWithPassword } from "@/lib/auth/actions";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { validateEmail } from "@/lib/auth/validation";
import { env } from "@/lib/env";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function SignIn() {
  const t = useT();
  const { colors } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    const e = validateEmail(email);
    setEmailError(e ? t(e) : null);
    setFormError(null);
    if (e || !password) return;
    setLoading(true);
    const res = await signInWithPassword(email, password);
    setLoading(false);
    if (!res.ok) {
      if (res.error === "authError.emailNotConfirmed") {
        router.push({ pathname: "/verify-email", params: { email: email.trim() } });
        return;
      }
      setFormError(res.error);
    }
    // On success the auth listener switches the navigator to onboarding/tabs.
  };

  return (
    <AuthScaffold
      title={t("auth.signIn.title")}
      subtitle={t("auth.signIn.subtitle")}
      footer={
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Text variant="callout" tone="muted">
            {t("auth.signIn.noAccount")}
          </Text>
          <Link href="/sign-up" asChild>
            <Pressable accessibilityRole="link" hitSlop={8}>
              <Text variant="callout" tone="primary">
                {t("auth.signIn.createAccount")}
              </Text>
            </Pressable>
          </Link>
        </View>
      }
    >
      <FormMessage text={formError ? t(formError) : null} />
      <Input
        label={t("auth.email")}
        value={email}
        onChangeText={setEmail}
        error={emailError}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Input
        ref={passwordRef}
        label={t("auth.password")}
        value={password}
        onChangeText={setPassword}
        secureToggle
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Link href={{ pathname: "/forgot-password", params: { email } }} asChild>
        <Pressable accessibilityRole="link" hitSlop={8} style={{ alignSelf: "flex-end" }}>
          <Text variant="callout" style={{ color: colors.primary }}>
            {t("auth.signIn.forgot")}
          </Text>
        </Pressable>
      </Link>
      <Button title={t("auth.signIn.cta")} loading={loading} disabled={!email || !password} onPress={() => void submit()} haptic="press" fullWidth />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
        <Text variant="footnote" tone="subtle">
          {t("common.or")}
        </Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
      </View>
      <SocialSignIn onError={setFormError} />
      {__DEV__ && env.demoMode ? (
        <Button
          title={t("mobile.demo.signIn")}
          variant="ghost"
          onPress={() => {
            // Development only: the fictional seeded student (supabase/seed). Never in production builds.
            setEmail("demo@syllo.dev");
            void signInWithPassword("demo@syllo.dev", "syllo-demo-2026").then((r) => !r.ok && setFormError(r.error));
          }}
        />
      ) : null}
    </AuthScaffold>
  );
}
