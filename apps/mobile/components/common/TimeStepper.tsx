/** Accessible "HH:mm" stepper (±15 min) — avoids a native picker dependency. */
import { Minus, Plus } from "lucide-react-native";
import { View } from "react-native";

import { IconButton, Text } from "@/components/ui";
import { useT } from "@/lib/i18n";

export function addMinutesHm(hm: string, delta: number): string {
  const [h, m] = hm.split(":").map(Number);
  const total = (((h ?? 0) * 60 + (m ?? 0) + delta) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function TimeStepper({ label, value, onChange, step = 15 }: { label: string; value: string; onChange: (v: string) => void; step?: number }) {
  const t = useT();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel={`${label} ${value}`}>
      <Text variant="callout" tone="muted" style={{ flex: 1 }}>{label}</Text>
      <IconButton icon={Minus} size={36} variant="filled" accessibilityLabel={t("common.a11y.decrease")} onPress={() => onChange(addMinutesHm(value, -step))} />
      <Text variant="h4" tabular style={{ width: 64, textAlign: "center" }}>{value}</Text>
      <IconButton icon={Plus} size={36} variant="filled" accessibilityLabel={t("common.a11y.increase")} onPress={() => onChange(addMinutesHm(value, step))} />
    </View>
  );
}
