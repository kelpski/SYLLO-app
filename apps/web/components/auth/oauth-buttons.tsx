"use client";

import { useActionState } from "react";
import { OAUTH_PROVIDER_CONFIG, OAUTH_PROVIDERS, type OAuthProvider } from "@syllo/auth";
import { oauthSignInAction } from "@/app/(auth)/actions";
import { IDLE } from "@/lib/auth/form-state";
import { useT } from "@/lib/i18n/client";
import type { ProviderAvailability } from "@/lib/supabase/auth-settings";
import { buttonClasses } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { FormMessage } from "./form-message";
import { AppleIcon, GoogleIcon } from "./provider-icons";
import { useFormStatus } from "react-dom";

const ICONS: Record<OAuthProvider, (p: { className?: string }) => React.JSX.Element> = {
  google: GoogleIcon,
  apple: AppleIcon,
};

function ProviderButton({ provider, availability }: { provider: OAuthProvider; availability: ProviderAvailability }) {
  const t = useT();
  const { pending, data } = useFormStatus();
  const label = OAUTH_PROVIDER_CONFIG[provider].label;
  const Icon = ICONS[provider];
  const disabled = availability === "disabled";
  const isPending = pending && data?.get("provider") === provider;
  return (
    <button
      type="submit"
      name="provider"
      value={provider}
      disabled={disabled || pending}
      title={disabled ? t("auth.oauth.notConfigured", { provider: label }) : undefined}
      className={buttonClasses("outline", "lg", "w-full")}
    >
      {isPending ? <Spinner /> : <Icon className="h-[18px] w-[18px]" />}
      {disabled ? (
        <>
          <span className="sm:hidden">{label}</span>
          <span className="hidden sm:inline">{t("auth.oauth.continueWith", { provider: label })}</span>
        </>
      ) : (
        <span>{t("auth.oauth.continueWith", { provider: label })}</span>
      )}
      {disabled ? (
        <span className="ml-1 rounded-md bg-background-secondary px-1.5 py-0.5 text-[11px] font-medium text-foreground-muted">
          {t("auth.oauth.notConfiguredShort")}
        </span>
      ) : null}
    </button>
  );
}

export function OAuthButtons({
  availability,
  next,
}: {
  availability: Record<OAuthProvider, ProviderAvailability>;
  next?: string | undefined;
}) {
  const [state, action] = useActionState(oauthSignInAction, IDLE);
  return (
    <form action={action} className="space-y-2.5">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div className="grid gap-2.5">
        {OAUTH_PROVIDERS.map((p) => (
          <ProviderButton key={p} provider={p} availability={availability[p]} />
        ))}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
