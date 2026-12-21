import type { Metadata } from "next";
import { MailOpen } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { AuthHeading } from "@/components/auth/auth-heading";
import { getT } from "@/lib/i18n/server";
import { ResendForm } from "./resend-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("auth.verify.metaTitle") };
}

export default async function VerifyEmailPage() {
  const { t } = await getT();
  const email = (await cookies()).get("syllo-pending-email")?.value;
  return (
    <div className="space-y-7">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft">
        <MailOpen aria-hidden className="h-6 w-6 text-primary-text" />
      </div>
      <AuthHeading
        title={t("auth.verify.title")}
        subtitle={email ? t("auth.verify.body", { email }) : t("auth.verify.bodyNoEmail")}
      />
      {email ? <ResendForm /> : null}
      <p className="text-sm text-foreground-secondary">
        {t("auth.verify.wrongEmail")}{" "}
        <Link href="/sign-up" className="font-medium text-primary-text hover:underline">
          {t("auth.verify.startOver")}
        </Link>
      </p>
    </div>
  );
}
