"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { checkAgeEligibility, type OAuthProvider } from "@syllo/auth";
import { AuthHeading } from "@/components/auth/auth-heading";
import { Divider } from "@/components/auth/divider";
import { FormMessage, useFieldError } from "@/components/auth/form-message";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { PasswordInput } from "@/components/auth/password-input";
import { SubmitButton } from "@/components/auth/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { describedBy, Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { IDLE } from "@/lib/auth/form-state";
import { useLocale, useT } from "@/lib/i18n/client";
import type { ProviderAvailability } from "@/lib/supabase/auth-settings";
import { signUpAction } from "../actions";

export function SignUpForm({
  next,
  providers,
  currentYear,
  termsUrl,
  privacyUrl,
  disabled,
}: {
  next: string | undefined;
  providers: Record<OAuthProvider, ProviderAvailability>;
  currentYear: number;
  termsUrl: string;
  privacyUrl: string;
  disabled: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const [state, action] = useActionState(signUpAction, IDLE);
  const fieldError = useFieldError(state);
  const values = state.status === "error" ? state.values : undefined;
  const [birthYear, setBirthYear] = useState(values?.birthYear ?? "");

  // Mirror the server's age rule to ask for confirmation only when the year is ambiguous.
  const year = Number(birthYear);
  const age = birthYear.length === 4 && Number.isInteger(year) ? checkAgeEligibility(year, "LV", new Date()) : null;
  const askConfirm = Boolean(age?.eligible && age.requiresParentalConsent && age.possibleAge && age.possibleAge.max >= age.digitalConsentAge);

  const e = {
    firstName: fieldError("firstName"),
    email: fieldError("email"),
    password: fieldError("password"),
    birthYear: fieldError("birthYear"),
    confirmAge: fieldError("confirmAge"),
    acceptTerms: fieldError("acceptTerms"),
    acceptPrivacy: fieldError("acceptPrivacy"),
  };

  return (
    <div className="space-y-7">
      <AuthHeading title={t("auth.signUp.title")} subtitle={t("auth.signUp.subtitle")} />

      <OAuthButtons availability={providers} next={next ?? "/onboarding"} />
      <Divider label={t("common.or")} />

      <form action={action} className="space-y-4" noValidate>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="country" value="LV" />

        <div className="grid gap-4 sm:grid-cols-[1fr_8.5rem]">
          <Field id="firstName" label={t("auth.signUp.firstName")} error={e.firstName}>
            <Input
              id="firstName"
              name="firstName"
              autoComplete="given-name"
              maxLength={50}
              required
              defaultValue={values?.firstName}
              aria-invalid={Boolean(e.firstName)}
              aria-describedby={describedBy("firstName", e.firstName)}
            />
          </Field>
          <Field id="birthYear" label={t("auth.signUp.birthYear")} error={e.birthYear}>
            <Input
              id="birthYear"
              name="birthYear"
              inputMode="numeric"
              autoComplete="bday-year"
              placeholder={String(currentYear - 15)}
              maxLength={4}
              required
              value={birthYear}
              onChange={(ev) => setBirthYear(ev.target.value.replace(/\D/g, "").slice(0, 4))}
              aria-invalid={Boolean(e.birthYear)}
              aria-describedby={describedBy("birthYear", e.birthYear)}
            />
          </Field>
        </div>
        {!e.birthYear ? <p className="-mt-2 text-[13px] text-foreground-muted">{t("auth.signUp.birthYearHint")}</p> : null}

        {askConfirm && age ? (
          <Checkbox
            id="confirmAge"
            name="confirmAge"
            error={e.confirmAge}
            label={t("auth.signUp.confirmAge", { age: age.digitalConsentAge })}
            hint={t("auth.signUp.confirmAgeHint", { year, younger: age.possibleAge!.min })}
          />
        ) : null}

        <Field id="email" label={t("auth.signIn.email")} error={e.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            defaultValue={values?.email}
            aria-invalid={Boolean(e.email)}
            aria-describedby={describedBy("email", e.email)}
          />
        </Field>
        <Field id="password" label={t("auth.signIn.password")} hint={t("auth.signUp.passwordHint")} error={e.password}>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={72}
            required
            aria-invalid={Boolean(e.password)}
            aria-describedby={describedBy("password", e.password, true)}
          />
        </Field>

        <div className="space-y-3 pt-1">
          <Checkbox
            id="acceptTerms"
            name="acceptTerms"
            error={e.acceptTerms}
            label={
              <>
                {t("auth.signUp.acceptTerms")}{" "}
                <a href={termsUrl} target="_blank" rel="noopener" className="font-medium text-primary-text underline-offset-2 hover:underline">
                  {t("auth.signUp.termsLink")}
                </a>
              </>
            }
          />
          <Checkbox
            id="acceptPrivacy"
            name="acceptPrivacy"
            error={e.acceptPrivacy}
            label={
              <>
                {t("auth.signUp.acceptPrivacy")}{" "}
                <a href={privacyUrl} target="_blank" rel="noopener" className="font-medium text-primary-text underline-offset-2 hover:underline">
                  {t("auth.signUp.privacyLink")}
                </a>
              </>
            }
          />
        </div>

        <FormMessage state={state} />
        <SubmitButton className="w-full" pendingLabel={t("auth.signUp.submitting")} disabled={disabled}>
          {t("auth.signUp.submit")}
        </SubmitButton>
      </form>

      <p className="text-center text-sm text-foreground-secondary">
        {t("auth.signUp.haveAccount")}{" "}
        <Link href={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"} className="font-medium text-primary-text hover:underline">
          {t("auth.signUp.signInLink")}
        </Link>
      </p>
    </div>
  );
}
