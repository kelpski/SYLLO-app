import { router, useLocalSearchParams } from "expo-router";
import { MailCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { Button } from "@/components/ui";
import { resendVerification } from "@/lib/auth/actions";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

export default function VerifyEmail() {
  const t = useT();
  const { colors } = useTheme();
  const { email = "" } = useLocalSearchParams<{ email?: string }>();
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<AuthErrorKey | null>(null);

  const resend = async () => {
    setLoading(true);
    setError(null);
    const res = await resendVerification(email);
    setLoading(false);
    if (res.ok) setResent(true);
    else setError(res.error);
  };

  return (
    <AuthScaffold title={t("auth.verify.title")} subtitle={t("auth.verify.body", { email })}>
      <View style={{ alignItems: "center", paddingVertical: 8 }}>
        <MailCheck size={56} color={colors.primary} strokeWidth={1.5} />
      </View>
      <FormMessage text={resent ? t("auth.verify.resent") : null} tone="success" />
      <FormMessage text={error ? t(error) : null} />
      <Button title={t("auth.verify.resend")} variant="secondary" loading={loading} disabled={!email} onPress={() => void resend()} fullWidth />
      <Button title={t("auth.verify.back")} variant="ghost" onPress={() => router.replace("/sign-in")} />
    </AuthScaffold>
  );
}
