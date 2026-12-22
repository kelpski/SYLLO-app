import type { Metadata } from "next";
import { AppSessionProvider } from "@/components/app-session";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { getAppSession, getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { integrationStatuses } from "@/lib/integrations-status";
import { ensureSignupConsents } from "@/lib/consents";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("onboarding.metaTitle") };
}

export default async function OnboardingPage() {
  const session = await getAppSession("/onboarding");
  const user = await getCurrentUser();
  if (user) await ensureSignupConsents(user);
  return (
    <AppSessionProvider value={session}>
      <OnboardingFlow initialStep={session.profile.onboarding_step} integrations={integrationStatuses()} />
    </AppSessionProvider>
  );
}
