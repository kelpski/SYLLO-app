"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { OAuthProvider } from "@syllo/auth";
import { AuthHeading } from "@/components/auth/auth-heading";
import { Divider } from "@/components/auth/divider";
import { FormMessage, useFieldError } from "@/components/auth/form-message";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { PasswordInput } from "@/components/auth/password-input";
import { SubmitButton } from "@/components/auth/submit-button";
import { describedBy, Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { IDLE } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import type { ProviderAvailability } from "@/lib/supabase/auth-settings";
import { demoSignInAction, signInAction } from "../actions";
import { FlaskConical } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";

export function SignInForm({
  next,
  providers,
  demoEnabled,
  disabled,
}: {
  next: string | undefined;
  providers: Record<OAuthProvider, ProviderAvailability>;
  demoEnabled: boolean;
  disabled: boolean;
}) {
  const t = useT();
  const [state, action] = useActionState(signInAction, IDLE);
  const fieldError = useFieldError(state);
  const values = state.status === "error" ? state.values : undefined;
  const emailError = fieldError("email");
  const passwordError = fieldError("password");
  const signUpHref = next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up";

  return (
    <div className="space-y-7">
      <AuthHeading title={t("auth.signIn.title")} subtitle={t("auth.signIn.subtitle")} />

      <OAuthButtons availability={providers} next={next} />
      <Divider label={t("common.or")} />

      <form action={action} className="space-y-4" noValidate>
        {next ? <input type="hidden" name="next" value={next} /> : null}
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
        <Field
          id="password"
          label={t("auth.signIn.password")}
          error={passwordError}
          trailing={
            <Link href="/forgot-password" className="text-[13px] font-medium text-primary-text hover:underline">
              {t("auth.signIn.forgotPassword")}
            </Link>
          }
        >
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            aria-invalid={Boolean(passwordError)}
            aria-describedby={describedBy("password", passwordError)}
          />
        </Field>
        <FormMessage state={state} />
        <SubmitButton className="w-full" pendingLabel={t("auth.signIn.submitting")} disabled={disabled}>
          {t("auth.signIn.submit")}
        </SubmitButton>
      </form>

      {demoEnabled ? <DemoSignIn /> : null}

      <p className="text-center text-sm text-foreground-secondary">
        {t("auth.signIn.noAccount")}{" "}
        <Link href={signUpHref} className="font-medium text-primary-text hover:underline">
          {t("auth.signIn.createAccount")}
        </Link>
      </p>
    </div>
  );
}

function DemoSignIn() {
  const t = useT();
  const [state, action] = useActionState(demoSignInAction, IDLE);
  return (
    <form action={action} className="space-y-2 rounded-2xl border border-dashed border-warning/60 bg-warning-soft/50 p-4">
      <button type="submit" className={buttonClasses("secondary", "md", "w-full")}>
        <FlaskConical aria-hidden className="h-4 w-4" />
        {t("auth.signIn.demo")}
      </button>
      <p className="text-center text-xs text-warning-text">{t("auth.signIn.demoHint")}</p>
      <FormMessage state={state} />
    </form>
  );
}
