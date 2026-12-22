/**
 * Stage-1 onboarding: the essentials needed before the app is usable (name, age gate and
 * consent for OAuth sign-ups, language, appearance), saved to `profiles`.
 * TODO(stage2): full 8-step onboarding (school & grade, subjects, timetable import,
 * study preferences, notifications, integrations) per DEVELOPMENT_PLAN Phase 1.
 */
import type { ThemePreference } from "@syllo/types";
import { useState } from "react";
import { View } from "react-native";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { Button, Checkbox, ErrorState, Input, SegmentedControl, Text } from "@/components/ui";
import { Screen } from "@/components/layout/Screen";
import { signOut } from "@/lib/auth/actions";
import { useAuth } from "@/lib/auth/AuthProvider";
import { completeOnboarding } from "@/lib/auth/profile";
import { validateBirthYear, validatePreferredName } from "@/lib/auth/validation";
import { deviceTimeZone } from "@/lib/dates";
import { useI18n, type Locale } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function Onboarding() {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useTheme();
  const { user, profile, hasAcceptedTerms, profileStatus, refreshProfile, setProfile } = useAuth();
  const meta = (user?.user_metadata ?? {}) as { preferred_name?: string; full_name?: string; birth_year?: number; terms_accepted_at?: string };

  const needsBirthYear = !(profile?.birth_year ?? meta.birth_year);
  // Email sign-ups accepted the Terms on the sign-up form (stored in metadata); OAuth sign-ups
  // accept here. Either way the consent is written to `consent_records` on completion.
  const acceptedAtSignUp = Boolean(meta.terms_accepted_at);
  const needsConsent = !hasAcceptedTerms && !acceptedAtSignUp;

  const [name, setName] = useState(profile?.preferred_name ?? meta.preferred_name ?? meta.full_name?.split(" ")[0] ?? "");
  const [birthYear, setBirthYear] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; birthYear?: string; consent?: string }>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (profileStatus === "error" && !profile) {
    return (
      <Screen>
        <ErrorState
          message={t("onboarding.saveFailed")}
          onRetry={() => void refreshProfile()}
          secondaryAction={{ label: t("settings.signOut"), onPress: () => void signOut() }}
        />
      </Screen>
    );
  }

  const submit = async () => {
    if (!user) return;
    const n = validatePreferredName(name);
    const y = needsBirthYear ? validateBirthYear(birthYear) : null;
    const next = {
      name: n ? t(n) : undefined,
      birthYear: y ? t(y) : undefined,
      consent: needsConsent && !consent ? t("validation.consentRequired") : undefined,
    };
    setErrors(next);
    setSaveError(null);
    if (next.name || next.birthYear || next.consent) return;
    setSaving(true);
    try {
      const row = await completeOnboarding(user.id, {
        preferredName: name,
        birthYear: needsBirthYear ? Number.parseInt(birthYear, 10) : null,
        locale,
        timezone: deviceTimeZone(),
        theme: preference,
        recordConsent: !hasAcceptedTerms,
      });
      setProfile(row); // navigator switches to the tabs
    } catch {
      setSaveError(t("onboarding.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthScaffold title={t("onboarding.title")} subtitle={t("onboarding.subtitle")}>
      <FormMessage text={saveError} />
      <Input label={t("auth.signUp.name")} value={name} onChangeText={setName} error={errors.name} maxLength={40} autoComplete="given-name" />
      {needsBirthYear ? (
        <Input
          label={t("auth.signUp.birthYear")}
          value={birthYear}
          onChangeText={(v) => setBirthYear(v.replace(/\D/g, "").slice(0, 4))}
          error={errors.birthYear}
          hint={t("auth.signUp.birthYearHint")}
          keyboardType="number-pad"
          maxLength={4}
        />
      ) : null}
      <View style={{ gap: 8 }}>
        <Text variant="footnote" tone="muted">
          {t("onboarding.language")}
        </Text>
        <SegmentedControl<Locale>
          value={locale}
          onChange={setLocale}
          options={[
            { value: "lv", label: t("language.lv") },
            { value: "en", label: t("language.en") },
          ]}
        />
      </View>
      <View style={{ gap: 8 }}>
        <Text variant="footnote" tone="muted">
          {t("onboarding.appearance")}
        </Text>
        <SegmentedControl<ThemePreference>
          value={preference}
          onChange={setPreference}
          options={[
            { value: "system", label: t("theme.system") },
            { value: "light", label: t("theme.light") },
            { value: "dark", label: t("theme.dark") },
          ]}
        />
      </View>
      {needsConsent ? (
        <View style={{ gap: 6 }}>
          <Checkbox checked={consent} onChange={setConsent} label={t("auth.signUp.consent")} celebrate={false} />
          {errors.consent ? (
            <Text variant="footnote" tone="danger">
              {errors.consent}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Button title={t("onboarding.cta")} loading={saving} onPress={() => void submit()} haptic="press" fullWidth />
    </AuthScaffold>
  );
}
