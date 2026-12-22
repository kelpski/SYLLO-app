import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@syllo/ui";
import { AuthHeading } from "@/components/auth/auth-heading";
import { ConfigNotice } from "@/components/auth/config-notice";
import { getT } from "@/lib/i18n/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "./reset-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("auth.reset.metaTitle") };
}

/** Reached from the password-recovery email via /auth/callback (which establishes the session). */
export default async function ResetPasswordPage() {
  const { t } = await getT();
  const supabase = await getSupabaseServerClient();
  if (!supabase) return <ConfigNotice t={t} />;

  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    return (
      <div className="space-y-7">
        <AuthHeading title={t("auth.reset.expiredTitle")} subtitle={t("auth.reset.expired")} />
        <Button asChild size="lg" fullWidth>
          <Link href="/forgot-password">{t("auth.reset.requestNew")}</Link>
        </Button>
      </div>
    );
  }
  return <ResetPasswordForm />;
}
