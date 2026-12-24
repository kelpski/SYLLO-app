/** Notification centre: delivered notifications (RLS `notifications` table), mark read, open. */
import { Stack, router } from "expo-router";
import { BellOff } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, EmptyState, SkeletonCard, Text } from "@/components/ui";
import { useNotificationsInbox, useTimeZone } from "@/lib/data/hooks";
import { invalidate } from "@/lib/data/queryBus";
import { useI18n } from "@/lib/i18n";
import { safeAppPath } from "@/lib/deepLinks";
import { getSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { hhmm } from "@/lib/time";

export default function Notifications() {
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const { colors } = useTheme();
  const inbox = useNotificationsInbox();
  const items = inbox.data ?? [];

  const markRead = async (ids: string[]) => {
    const db = getSupabase();
    if (!db || !ids.length) return;
    await db.from("notifications").update({ read_at: new Date().toISOString() }).in("id", ids);
    invalidate("notifications");
  };

  return (
    <Screen edgeTop={false} onRefresh={() => void inbox.refresh()} refreshing={false}>
      <Stack.Screen options={{ title: t("notifications.title") }} />
      {inbox.loading && !items.length ? (
        <SkeletonCard />
      ) : inbox.error && !items.length ? (
        <ApiStateNotice error={inbox.error} onRetry={() => void inbox.refresh()} />
      ) : !items.length ? (
        <EmptyState icon={BellOff} title={t("notifications.empty")} />
      ) : (
        <>
          <Button title={t("notifications.markAllRead")} variant="ghost" size="sm" onPress={() => void markRead(items.filter((n) => !n.read_at).map((n) => n.id))} />
          {items.map((n) => {
            const url = (n.data as { url?: string } | null)?.url;
            return (
              <Pressable
                key={n.id}
                accessibilityRole="button"
                onPress={() => {
                  void markRead([n.id]);
                  if (n.task_id) router.push({ pathname: "/tasks/[id]", params: { id: n.task_id } });
                  else if (url) router.push(safeAppPath(url) as never);
                }}
              >
                <Card style={{ gap: 4, borderColor: n.read_at ? colors.border : colors.primary }}>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Text variant="caption" tone="muted" style={{ flex: 1 }}>{t(`notifications.categories.${n.category}`)}</Text>
                    <Text variant="caption" tone="subtle" tabular>{new Date(n.scheduled_for).toLocaleDateString(intlLocale, { day: "numeric", month: "short", timeZone: tz })} {hhmm(new Date(n.scheduled_for), tz, intlLocale)}</Text>
                  </View>
                  <Text variant="bodyStrong">{n.title}</Text>
                  {n.body ? <Text variant="footnote" tone="muted">{n.body}</Text> : null}
                </Card>
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}
