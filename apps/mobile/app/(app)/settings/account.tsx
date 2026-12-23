import { router } from "expo-router";

import { Screen } from "@/components/layout/Screen";
import { PersonalStep } from "@/components/onboarding/Steps";

export default function AccountSettings() {
  return (
    <Screen edgeTop={false}>
      <PersonalStep onNext={() => router.back()} />
    </Screen>
  );
}
