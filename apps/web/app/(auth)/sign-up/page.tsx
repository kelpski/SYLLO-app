import type { Metadata } from "next";
import { safeNextPath } from "@syllo/auth";
import { ConfigNotice } from "@/components/auth/config-notice";
import { Alert } from "@/components/ui/alert";
import { getLegalUrl, isSupabaseConfigured } from "@/lib/env";
import { getT } from "@/lib/i18n/server";
import { getAuthSettings } from "@/lib/supabase/auth-settings";
import { first } from "../search-params";
import { SignUpForm } from "./sign-up-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("auth.signUp.metaTitle") };
}

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const params = await searchParams;
  const { t, locale } = await getT();
  const rawNext = first(params.next);
  const configured = isSupabaseConfigured();
  const settings = await getAuthSettings();
  return (
    <div className="space-y-6">
      {!configured ? <ConfigNotice t={t} /> : null}
      {settings.signupDisabled ? <Alert tone="warning">{t("auth.errors.signupDisabled")}</Alert> : null}
      <SignUpForm
        next={rawNext ? safeNextPath(rawNext) : undefined}
        providers={settings.providers}
        currentYear={new Date().getUTCFullYear()}
        termsUrl={getLegalUrl("terms", locale)}
        privacyUrl={getLegalUrl("privacy", locale)}
        disabled={!configured || settings.signupDisabled}
      />
    </div>
  );
}
