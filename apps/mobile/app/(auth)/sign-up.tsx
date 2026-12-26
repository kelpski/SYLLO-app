import { Link, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, TextInput, View } from "react-native";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { Button, Checkbox, Input, Text } from "@/components/ui";
import { signUp } from "@/lib/auth/actions";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { fetchProviderAvailability } from "@/lib/auth/providers";
import {
  passwordStrength,
  validateBirthYear,
  validateEmail,
  validatePassword,
  validatePreferredName,
} from "@/lib/auth/validation";
import { deviceTimeZone } from "@/lib/time";
import { env } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

type Field = "name" | "birthYear" | "email" | "password" | "consent";

export default function SignUp() {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const [name, setName] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [signupDisabled, setSignupDisabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const yearRef = useRef<ComponentRef<typeof TextInput>>(null);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    void fetchProviderAvailability().then((p) => setSignupDisabled(p.known && p.signupDisabled));
  }, []);

  const strength = passwordStrength(password);
  const strengthColor = [colors.danger, colors.danger, colors.warning, colors.success, colors.success][strength];

  const submit = async () => {
    const next: Partial<Record<Field, string>> = {};
    const n = validatePreferredName(name);
    const y = validateBirthYear(birthYear);
    const e = validateEmail(email);
    const p = validatePassword(password);
    if (n) next.name = t(n);
    if (y) next.birthYear = t(y);
    if (e) next.email = t(e);
    if (p) next.password = t(p);
    if (!consent) next.consent = t("validation.consentRequired");
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;
    setLoading(true);
    const res = await signUp({
      email,
      password,
      preferredName: name,
      birthYear: Number.parseInt(birthYear, 10),
      locale,
      timezone: deviceTimeZone(),
    });
    setLoading(false);
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    if (res.needsVerification) router.replace({ pathname: "/verify-email", params: { email: email.trim() } });
  };

  const openDoc = (path: "terms" | "privacy") => {
    // Same URLs as the web app: `${APP_MARKETING_URL}/{locale}/terms|privacy`.
    if (env.marketingUrl) void WebBrowser.openBrowserAsync(`${env.marketingUrl}/${locale}/${path}`);
  };

  return (
    <AuthScaffold
      title={t("auth.signUp.title")}
      subtitle={t("auth.signUp.subtitle")}
      footer={
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Text variant="callout" tone="muted">
            {t("auth.signUp.haveAccount")}
          </Text>
          <Link href="/sign-in" asChild>
            <Pressable accessibilityRole="link" hitSlop={8}>
              <Text variant="callout" tone="primary">
                {t("auth.signIn.cta")}
              </Text>
            </Pressable>
          </Link>
        </View>
      }
    >
      {signupDisabled ? <FormMessage text={t("auth.signUp.disabled")} tone="muted" /> : null}
      <FormMessage text={formError ? t(formError) : null} />
      <Input
        label={t("auth.signUp.name")}
        placeholder={t("auth.signUp.namePlaceholder")}
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoComplete="given-name"
        textContentType="givenName"
        returnKeyType="next"
        maxLength={40}
        onSubmitEditing={() => yearRef.current?.focus()}
      />
      <Input
        ref={yearRef}
        label={t("auth.signUp.birthYear")}
        value={birthYear}
        onChangeText={(v) => setBirthYear(v.replace(/\D/g, "").slice(0, 4))}
        error={errors.birthYear}
        hint={t("auth.signUp.birthYearHint")}
        keyboardType="number-pad"
        maxLength={4}
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
      />
      <Input
        ref={emailRef}
        label={t("auth.email")}
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <View style={{ gap: 8 }}>
        <Input
          ref={passwordRef}
          label={t("auth.password")}
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureToggle
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
        />
        {password ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel={t(`auth.strength.${strength}`)}>
            <View style={{ flex: 1, flexDirection: "row", gap: 4 }}>
              {[1, 2, 3, 4].map((level) => (
                <View key={`strength-${level}`} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: level <= strength ? strengthColor : colors.border }} />
              ))}
            </View>
            <Text variant="caption" tone="muted">
              {t(`auth.strength.${strength}`)}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ gap: 6 }}>
        <Checkbox checked={consent} onChange={setConsent} label={t("auth.signUp.consent")} celebrate={false} />
        {env.marketingUrl ? (
          <View style={{ flexDirection: "row", gap: 16, paddingLeft: 36 }}>
            <Pressable accessibilityRole="link" onPress={() => openDoc("terms")} hitSlop={8}>
              <Text variant="footnote" tone="primary">
                {t("auth.signUp.terms")}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => openDoc("privacy")} hitSlop={8}>
              <Text variant="footnote" tone="primary">
                {t("auth.signUp.privacy")}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {errors.consent ? (
          <Text variant="footnote" tone="danger">
            {errors.consent}
          </Text>
        ) : null}
      </View>
      <Button title={t("auth.signUp.cta")} loading={loading} disabled={signupDisabled} onPress={() => void submit()} haptic="press" fullWidth />
    </AuthScaffold>
  );
}
