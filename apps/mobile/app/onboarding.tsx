/**
 * 8-step onboarding (same rows and step tracking as the web: `profiles.onboarding_step`,
 * `onboarding_completed_at`). Needs a connection (it writes your profile) — offline it says so.
 */
import { updateProfile } from "@syllo/database";
import { LogOut } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AcademicStep, CalendarStep, NotificationsStep, PersonalStep, PlanStep, SchoolStep, StudyStep, WelcomeStep } from "@/components/onboarding/Steps";
import { Screen } from "@/components/layout/Screen";
import { ErrorState, IconButton, OfflineBanner, Text } from "@/components/ui";
import { signOut } from "@/lib/auth/actions";
import { useAuth } from "@/lib/auth/AuthProvider";
import { markOnboarded, setOnboardingStep } from "@/lib/auth/profile";
import { useT } from "@/lib/i18n";
import { ignoreFailure } from "@/lib/ignoreFailure";
import { ONBOARDING_STEPS, resumeStep } from "@/lib/onboarding";
import { requireSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function Onboarding() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { colors, reducedMotion } = useTheme();
  const { user, profile, profileStatus, refreshProfile } = useAuth();
  const [localStep, setStep] = useState(() => resumeStep(profile?.onboarding_step));
  // Resume where the student left off on any device (profiles.onboarding_step).
  const step = Math.max(localStep, resumeStep(profile?.onboarding_step));

  if (profileStatus === "error" && !profile) {
    return (
      <Screen>
        <ErrorState message={t("onboarding.saveFailed")} onRetry={() => void refreshProfile()} secondaryAction={{ label: t("settings.signOut"), onPress: () => void signOut() }} />
      </Screen>
    );
  }

  const go = (next: number) => {
    setStep(next);
    // The step is kept locally too, and finishing onboarding saves completion, so this is only resume-on-another-device.
    void ignoreFailure(setOnboardingStep(requireSupabase(), next), "save onboarding progress");
  };
  const next = () => go(Math.min(step + 1, ONBOARDING_STEPS.length - 1));
  const back = step > 0 ? () => go(step - 1) : undefined;
  const finish = async () => {
    if (!user) return;
    await updateProfile(requireSupabase(), { onboarding_completed_at: new Date().toISOString(), onboarding_step: ONBOARDING_STEPS.length });
    await markOnboarded(user.id);
    await refreshProfile(); // navigator switches to the tabs
  };

  const id = ONBOARDING_STEPS[step]!;
  const content = {
    welcome: <WelcomeStep onNext={next} />,
    personal: <PersonalStep onNext={next} onBack={back} />,
    academic: <AcademicStep onNext={next} onBack={back} />,
    school: <SchoolStep onNext={next} onBack={back} />,
    calendar: <CalendarStep onNext={next} onBack={back} />,
    study: <StudyStep onNext={next} onBack={back} />,
    notifications: <NotificationsStep onNext={next} onBack={back} />,
    plan: <PlanStep onBack={back} onFinish={finish} />,
  }[id];

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>{t("onboarding.progress", { current: step + 1, total: ONBOARDING_STEPS.length })}</Text>
          <IconButton icon={LogOut} size={34} accessibilityLabel={t("settings.signOut")} onPress={() => void signOut()} />
        </View>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: ONBOARDING_STEPS.length, now: step + 1 }} style={{ flexDirection: "row", gap: 4 }}>
          {ONBOARDING_STEPS.map((s, i) => (
            <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? colors.primary : colors.border }} />
          ))}
        </View>
        <OfflineBanner />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 32 }}>
        <Animated.View key={id} entering={reducedMotion ? undefined : FadeInRight.duration(220)}>
          {content}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
