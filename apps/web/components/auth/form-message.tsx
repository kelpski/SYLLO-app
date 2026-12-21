"use client";

import type { FormState } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import { Alert } from "../ui/alert";

export function FormMessage({ state }: { state: FormState }) {
  const t = useT();
  if (state.status === "error" && state.message) {
    return <Alert tone="error">{t(state.message, state.messageVars)}</Alert>;
  }
  if (state.status === "success") {
    return <Alert tone="success">{t(state.message, state.messageVars)}</Alert>;
  }
  return null;
}

/** Translated field error for a form state. */
export function useFieldError(state: FormState) {
  const t = useT();
  return (field: string): string | undefined => {
    if (state.status !== "error") return undefined;
    const key = state.fieldErrors?.[field];
    return key ? t(key, state.messageVars) : undefined;
  };
}
