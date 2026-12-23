import { router } from "expo-router";

import { Screen } from "@/components/layout/Screen";
import { AcademicStep, SchoolStep } from "@/components/onboarding/Steps";

export default function SchoolSettings() {
  return (
    <Screen edgeTop={false}>
      <AcademicStep onNext={() => undefined} />
      <SchoolStep onNext={() => router.back()} />
    </Screen>
  );
}
