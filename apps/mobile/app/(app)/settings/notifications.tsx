import { router } from "expo-router";

import { Screen } from "@/components/layout/Screen";
import { NotificationsStep } from "@/components/onboarding/Steps";

export default function NotificationSettings() {
  return (
    <Screen edgeTop={false}>
      <NotificationsStep onNext={() => router.back()} />
    </Screen>
  );
}
