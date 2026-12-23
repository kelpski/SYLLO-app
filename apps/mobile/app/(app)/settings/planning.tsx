import { router } from "expo-router";

import { Screen } from "@/components/layout/Screen";
import { StudyStep } from "@/components/onboarding/Steps";

export default function PlanningSettings() {
  return (
    <Screen edgeTop={false}>
      <StudyStep onNext={() => router.back()} />
    </Screen>
  );
}
