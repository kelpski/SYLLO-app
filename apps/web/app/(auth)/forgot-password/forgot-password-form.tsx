"use client";

import { ArrowLeft, MailCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { AuthHeading } from "@/components/auth/auth-heading";
import { FormMessage, useFieldError } from "@/components/auth/form-message";
import { SubmitButton } from "@/components/auth/submit-button";
import { describedBy, Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { IDLE } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import { forgotPasswordAction } from "../actions";

export function ForgotPasswordForm({ disabled }: { disabled: boolean }) {
  const t = useT();
  const [state, action] = useActionState(forgotPasswordAction, IDLE);
  const fieldError = useFieldError(state);
  const emailError = fieldError("email");
  const values = state.status === "error" ? state.values : undefined;

  return (
    <div className="space-y-7">
      <AuthHeading title={t("auth.forgot.title")} subtitle={t("auth.forgot.subtitle")} />
      {state.status === "success" ? (
        <div className="flex gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <MailCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-success-text" />
          <p role="status" className="text-sm text-foreground-secondary">
            {t(state.message, state.messageVars)}
          </p>
        </div>
      ) : (
        <form action={action} className="space-y-4" noValidate>
          <Field id="email" label={t("auth.signIn.email")} error={emailError}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              defaultValue={values?.email}
              aria-invalid={Boolean(emailError)}
              aria-describedby={describedBy("email", emailError)}
            />
          </Field>
          <FormMessage state={state} />
          <SubmitButton className="w-full" pendingLabel={t("auth.forgot.submitting")} disabled={disabled}>
            {t("auth.forgot.submit")}
          </SubmitButton>
        </form>
      )}
      <Link href="/sign-in" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-text hover:underline">
        <ArrowLeft aria-hidden className="h-4 w-4" />
        {t("auth.forgot.backToSignIn")}
      </Link>
    </div>
  );
}
