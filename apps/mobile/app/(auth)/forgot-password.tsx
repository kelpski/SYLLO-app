import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { Button, Input } from "@/components/ui";
import { requestPasswordReset } from "@/lib/auth/actions";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { validateEmail } from "@/lib/auth/validation";
import { useT } from "@/lib/i18n";

export default function ForgotPassword() {
  const t = useT();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const e = validateEmail(email);
    setError(e ? t(e) : null);
    setFormError(null);
    if (e) return;
    setLoading(true);
    const res = await requestPasswordReset(email);
    setLoading(false);
    if (res.ok) setSent(true);
    else setFormError(res.error);
  };

  return (
    <AuthScaffold title={t("auth.forgot.title")} subtitle={t("auth.forgot.body")}>
      <FormMessage text={formError ? t(formError) : null} />
      <FormMessage text={sent ? t("auth.forgot.sent", { email: email.trim() }) : null} tone="success" />
      <Input
        label={t("auth.email")}
        value={email}
        onChangeText={setEmail}
        error={error}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="send"
        onSubmitEditing={() => void submit()}
      />
      <Button title={t("auth.forgot.cta")} loading={loading} onPress={() => void submit()} fullWidth />
      <Button title={t("auth.verify.back")} variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace("/sign-in"))} />
    </AuthScaffold>
  );
}
