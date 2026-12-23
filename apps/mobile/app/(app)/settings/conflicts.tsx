/**
 * Conflict resolution: changes made offline that collided with an edit on another device (or
 * were rejected). Side-by-side "yours vs. theirs"; nothing is ever discarded silently.
 */
import { Check, RotateCcw, Trash } from "lucide-react-native";
import { View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { Button, Card, EmptyState, Text } from "@/components/ui";
import { usePendingMutations } from "@/lib/data/hooks";
import { useT } from "@/lib/i18n";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

const SHOWN = ["title", "status", "due_date", "due_time", "estimated_minutes", "starts_at", "ends_at", "notes", "is_completed", "manual_priority", "value"];

function fmt(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

export default function Conflicts() {
  const t = useT();
  const { colors } = useTheme();
  const engine = useSyncEngine();
  const items = usePendingMutations().filter((m) => m.status === "conflict" || m.status === "failed");

  if (!items.length) return <Screen edgeTop={false}><EmptyState icon={Check} title={t("sync.synced")} /></Screen>;

  return (
    <Screen edgeTop={false}>
      {items.map((m) => {
        const server = m.conflict?.serverRow ?? null;
        const fields = Object.keys(m.payload).filter((k) => SHOWN.includes(k));
        return (
          <Card key={m.id} style={{ gap: 10, borderColor: m.status === "conflict" ? colors.warning : colors.danger }}>
            <Text variant="bodyStrong">{fmt(server?.title ?? m.payload.title ?? t(`mobile.entity.${m.entity}`))}</Text>
            <Text variant="footnote" tone={m.status === "conflict" ? "warning" : "danger"}>
              {m.status === "conflict" ? t("sync.conflict") : t("mobile.conflicts.failed", { reason: m.lastError ?? "" })}
            </Text>
            {fields.map((f) => (
              <View key={f} style={{ flexDirection: "row", gap: 8 }}>
                <Text variant="caption" tone="muted" style={{ width: 90 }}>{t(`mobile.field.${f}`)}</Text>
                <View style={{ flex: 1, padding: 6, borderRadius: radii.xs, backgroundColor: colors.primarySoft }}>
                  <Text variant="caption">{t("mobile.conflicts.mine")}: {fmt(m.payload[f])}</Text>
                </View>
                {server ? (
                  <View style={{ flex: 1, padding: 6, borderRadius: radii.xs, backgroundColor: colors.backgroundMuted }}>
                    <Text variant="caption">{t("mobile.conflicts.theirs")}: {fmt(server[f])}</Text>
                  </View>
                ) : null}
              </View>
            ))}
            {m.status === "conflict" ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button title={t("sync.conflictKeepMine")} size="sm" style={{ flex: 1 }} onPress={() => void engine?.queue.resolveConflict(m.id, "keep_local").then(() => engine.drain())} />
                <Button title={t("sync.conflictKeepTheirs")} size="sm" variant="secondary" style={{ flex: 1 }} onPress={() => void engine?.queue.resolveConflict(m.id, "keep_server")} />
              </View>
            ) : (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button title={t("sync.retry")} icon={RotateCcw} size="sm" style={{ flex: 1 }} onPress={() => void engine?.queue.retry(m.id).then(() => engine.drain())} />
                <Button title={t("common.actions.discard")} icon={Trash} size="sm" variant="ghost" style={{ flex: 1 }} onPress={() => void engine?.queue.discard(m.id)} />
              </View>
            )}
          </Card>
        );
      })}
    </Screen>
  );
}
