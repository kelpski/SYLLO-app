/** New one-off calendar event (queued offline; protected time is never planned over). */
import type { EventType } from "@syllo/types";
import { addDaysLocal, localDateTimeToInstant } from "@syllo/utils";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { ChipRow } from "@/components/common/Chips";
import { TimeStepper } from "@/components/common/TimeStepper";
import { Screen } from "@/components/layout/Screen";
import { Button, Checkbox, Input, Text, useToast } from "@/components/ui";
import { useTimeZone, useToday } from "@/lib/data/hooks";
import { newId } from "@/lib/data/mutations";
import { useI18n } from "@/lib/i18n";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";

const TYPES: EventType[] = ["personal_appointment", "sports_training", "work", "travel", "test_preparation", "custom"];

export default function NewEvent() {
  const params = useLocalSearchParams<{ date?: string }>();
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const today = useToday();
  const engine = useSyncEngine();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<EventType>("personal_appointment");
  const [date, setDate] = useState(params.date ?? today);
  const [start, setStart] = useState("16:00");
  const [end, setEnd] = useState("17:00");
  const [isProtected, setProtected] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!engine) return;
    const s = localDateTimeToInstant(date, start, tz);
    let e = localDateTimeToInstant(date, end, tz);
    if (e <= s) e = new Date(e.getTime() + 86_400_000);
    await engine.enqueue({
      entity: "event",
      entityId: newId(),
      op: "create",
      payload: {
        title: (title.trim() || t(`calendar.eventTypes.${type}`)).slice(0, 300),
        event_type: type,
        starts_at: s.toISOString(),
        ends_at: e.toISOString(),
        all_day: false,
        timezone: tz,
        is_protected: isProtected,
        owner: "syllo",
      },
    });
    toast.show({ message: t("common.states.saved"), tone: "success" });
    router.back();
  };

  const days = Array.from({ length: 10 }, (_, i) => addDaysLocal(today, i));
  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t("calendar.actions.addEvent") }} />
      <Input label={t("calendar.fields.title")} value={title} onChangeText={(v) => { setTitle(v); setError(null); }} error={error} placeholder={t(`calendar.eventTypes.${type}`)} maxLength={300} />
      <Text variant="footnote" tone="muted">{t("calendar.fields.type")}</Text>
      <ChipRow value={type} onChange={setType} options={TYPES.map((ty) => ({ value: ty, label: t(`calendar.eventTypes.${ty}`) }))} />
      <Text variant="footnote" tone="muted">{t("mobile.calendar.date")}</Text>
      <ChipRow
        value={date}
        onChange={setDate}
        options={[...new Set([date, ...days])].sort().map((d) => ({ value: d, label: new Date(`${d}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) }))}
      />
      <View style={{ gap: 10 }}>
        <TimeStepper label={t("calendar.fields.start")} value={start} onChange={setStart} />
        <TimeStepper label={t("calendar.fields.end")} value={end} onChange={setEnd} />
      </View>
      <Checkbox checked={isProtected} onChange={setProtected} label={t("mobile.calendar.protected")} celebrate={false} />
      <Button title={t("common.actions.save")} onPress={() => void save()} fullWidth />
    </Screen>
  );
}
