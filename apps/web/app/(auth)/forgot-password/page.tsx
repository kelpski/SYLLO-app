import type { Metadata } from "next";
import { ConfigNotice } from "@/components/auth/config-notice";
import { isSupabaseConfigured } from "@/lib/env";
import { getT } from "@/lib/i18n/server";
import { ForgotPasswordForm } from "./forgot-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("auth.forgot.metaTitle") };
}

export default async function ForgotPasswordPage() {
  const { t } = await getT();
  const configured = isSupabaseConfigured();
  return (
    <div className="space-y-6">
      {!configured ? <ConfigNotice t={t} /> : null}
      <ForgotPasswordForm disabled={!configured} />
    </div>
  );
}
