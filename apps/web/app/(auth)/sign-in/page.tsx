import type { Metadata } from "next";
import { safeNextPath } from "@syllo/auth";
import { ConfigNotice } from "@/components/auth/config-notice";
import { Alert } from "@/components/ui/alert";
import { isDemoModeEnabled, isSupabaseConfigured } from "@/lib/env";
import { getT } from "@/lib/i18n/server";
import { getAuthSettings } from "@/lib/supabase/auth-settings";
import { first, SIGN_IN_ERRORS, SIGN_IN_NOTICES } from "../search-params";
import { SignInForm } from "./sign-in-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("auth.signIn.metaTitle") };
}

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const { t } = await getT();
  const rawNext = first(params.next);
  const next = rawNext ? safeNextPath(rawNext) : undefined;
  const errorKey = SIGN_IN_ERRORS[first(params.error) ?? ""];
  const noticeKey = SIGN_IN_NOTICES[first(params.notice) ?? ""];
  const configured = isSupabaseConfigured();
  const settings = await getAuthSettings();

  return (
    <div className="space-y-6">
      {!configured ? <ConfigNotice t={t} /> : null}
      {errorKey ? <Alert tone="error">{t(errorKey)}</Alert> : null}
      {noticeKey ? <Alert tone="success">{t(noticeKey)}</Alert> : null}
      <SignInForm next={next} providers={settings.providers} demoEnabled={isDemoModeEnabled()} disabled={!configured} />
    </div>
  );
}
