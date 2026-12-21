import { useState } from "react";

import { AuthScaffold, FormMessage } from "@/components/auth/AuthScaffold";
import { Button, Input, useToast } from "@/components/ui";
import { updatePassword } from "@/lib/auth/actions";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { AuthErrorKey } from "@/lib/auth/errors";
import { validatePassword } from "@/lib/auth/validation";
import { useT } from "@/lib/i18n";

export default function ResetPassword() {
  const t = useT();
  const toast = useToast();
  const { setRecovery } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const p = validatePassword(password);
    const next = {
      password: p ? t(p) : undefined,
      confirm: password !== confirm ? t("validation.passwordMismatch") : undefined,
    };
    setErrors(next);
    setFormError(null);
    if (next.password || next.confirm) return;
    setLoading(true);
    const res = await updatePassword(password);
    setLoading(false);
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    toast.show({ message: t("auth.reset.done"), tone: "success" });
    setRecovery(false); // navigator moves on to onboarding / tabs
  };

  return (
    <AuthScaffold title={t("auth.reset.title")}>
      <FormMessage text={formError ? t(formError) : null} />
      <Input label={t("auth.newPassword")} value={password} onChangeText={setPassword} error={errors.password} secureToggle autoComplete="new-password" textContentType="newPassword" />
      <Input label={t("auth.confirmPassword")} value={confirm} onChangeText={setConfirm} error={errors.confirm} secureToggle autoComplete="new-password" textContentType="newPassword" onSubmitEditing={() => void submit()} />
      <Button title={t("auth.reset.cta")} loading={loading} onPress={() => void submit()} fullWidth />
    </AuthScaffold>
  );
}
