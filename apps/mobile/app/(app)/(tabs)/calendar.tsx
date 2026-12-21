import { CalendarDays } from "lucide-react-native";

import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { EmptyState } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

// TODO(stage2): day / 3-day / week / month / agenda views from cached timetable + events.
export default function Calendar() {
  const { t, intlLocale } = useI18n();
  return (
    <Screen withTabBar>
      <ScreenHeader eyebrow={new Date().toLocaleDateString(intlLocale, { month: "long", year: "numeric" })} title={t("calendar.title")} />
      <EmptyState icon={CalendarDays} title={t("calendar.empty.title")} body={t("calendar.empty.body")} />
    </Screen>
  );
}
