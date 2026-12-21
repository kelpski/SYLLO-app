import type { Metadata } from "next";
import { LogOut, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Logo } from "@/components/ui/logo";
import { requireUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("onboarding.metaTitle") };
}

/** TEMPORARY — TODO(stage2): the 8-step onboarding flow (writes profiles.onboarding_completed_at). */
export default async function OnboardingPage() {
  await requireUser("/onboarding");
  const { t } = await getT();
  return (
    <div className="flex min-h-dvh flex-col items-center bg-background px-6 py-10">
      <Logo />
      <main id="main" className="flex w-full flex-1 items-center justify-center">
        <Card className="w-full max-w-lg">
          <EmptyState
            icon={Sparkles}
            title={t("onboarding.title")}
            description={t("onboarding.body")}
            action={
              <form action="/auth/sign-out" method="post">
                <Button type="submit" variant="outline">
                  <LogOut aria-hidden className="h-4 w-4" />
                  {t("onboarding.signOut")}
                </Button>
              </form>
            }
          />
        </Card>
      </main>
    </div>
  );
}
