"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/auth/form-message";
import { SubmitButton } from "@/components/auth/submit-button";
import { IDLE } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import { resendVerificationAction } from "../actions";

/** Resends the confirmation email to the address kept in an httpOnly cookie after sign-up. */
export function ResendForm() {
  const t = useT();
  const [state, action] = useActionState(resendVerificationAction, IDLE);
  return (
    <form action={action} className="space-y-3">
      <SubmitButton variant="secondary" className="w-full" pendingLabel={t("auth.verify.resending")}>
        {t("auth.verify.resend")}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
