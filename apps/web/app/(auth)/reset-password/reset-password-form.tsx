"use client";

import { useActionState } from "react";
import { AuthHeading } from "@/components/auth/auth-heading";
import { FormMessage, useFieldError } from "@/components/auth/form-message";
import { PasswordInput } from "@/components/auth/password-input";
import { SubmitButton } from "@/components/auth/submit-button";
import { IDLE } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import { resetPasswordAction } from "../actions";
import { Field } from "@syllo/ui";

export function ResetPasswordForm() {
  const t = useT();
  const [state, action] = useActionState(resetPasswordAction, IDLE);
  const fieldError = useFieldError(state);
  const pw = fieldError("password");
  const confirm = fieldError("confirmPassword");
  return (
    <div className="space-y-7">
      <AuthHeading title={t("auth.reset.title")} subtitle={t("auth.reset.subtitle")} />
      <form action={action} className="space-y-4" noValidate>
        <Field id="password" label={t("auth.reset.newPassword")} hint={t("auth.signUp.passwordHint")} error={pw}>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={72}
            required
          />
        </Field>
        <Field id="confirmPassword" label={t("auth.reset.confirmPassword")} error={confirm}>
          <PasswordInput
            id="confirmPassword"
            name="confirmPassword"
            autoComplete="new-password"
            required
          />
        </Field>
        <FormMessage state={state} />
        <SubmitButton className="w-full" pendingLabel={t("auth.reset.submitting")}>
          {t("auth.reset.submit")}
        </SubmitButton>
      </form>
    </div>
  );
}
