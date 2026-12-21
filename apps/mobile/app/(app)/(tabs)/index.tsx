import { router } from "expo-router";
import { Plus, Sparkles } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { Screen } from "@/components/layout/Screen";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { TaskRow } from "@/components/tasks/TaskRow";
import { useQuickAdd } from "@/components/quick-add/QuickAddProvider";
import { Card, EmptyState, OfflineBanner, ProgressRing, SkeletonCard, Text } from "@/components/ui";
import { useAuth, useDisplayName } from "@/lib/auth/AuthProvider";
import { dayPart, toLocalISODate } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { useLocalTasks } from "@/lib/tasks/localTasks";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { palette } from "@/theme/tokens";

export default function Home() {
  const { t, intlLocale } = useI18n();
  const { colors } = useTheme();
  const { profile } = useAuth();
  const name = useDisplayName();
  const { open } = useQuickAdd();
  const { tasks, loading, reload } = useLocalTasks();

  const now = new Date();
  const today = toLocalISODate(now);
  const greetingKey = `home.greeting.${dayPart(now)}` as const;
  const todays = tasks.filter((x) => x.due_date === today);
  const done = todays.filter((x) => x.status === "completed").length;
  const upcoming = tasks.filter((x) => x.status !== "completed" && x.due_date !== today).slice(0, 5);

  return (
    <Screen withTabBar onRefresh={() => void reload()} refreshing={false}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="overline" tone="muted" style={{ textTransform: "uppercase" }}>
            {now.toLocaleDateString(intlLocale, { weekday: "long", day: "numeric", month: "long" })}
          </Text>
          <Text variant="title1" numberOfLines={2}>
            {name ? t(greetingKey, { name }) : t("home.greeting.anonymous")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("home.openProfile")}
          onPress={() => router.push("/settings")}
          hitSlop={8}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.lavender,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text variant="bodyStrong" style={{ color: "#1B1446" }}>
            {(name ?? "S").slice(0, 1).toUpperCase()}
          </Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <SyncStatusPill />
        {profile?.is_demo ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: `${colors.warning}22` }}>
            <Sparkles size={12} color={colors.warning} />
            <Text variant="caption" tone="warning">
              {t("settings.demo")}
            </Text>
          </View>
        ) : null}
      </View>
      <OfflineBanner />

      {loading ? (
        <SkeletonCard />
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState icon={Plus} title={t("home.empty.title")} body={t("home.empty.body")} action={{ label: t("home.empty.cta"), onPress: open, icon: Plus }} />
        </Card>
      ) : (
        <>
          <Card style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            <ProgressRing
              progress={todays.length ? done / todays.length : 0}
              size={64}
              strokeWidth={7}
              accessibilityLabel={`${t("home.today")}: ${done}/${todays.length}`}
            >
              <Text variant="callout" tabular>
                {done}/{todays.length}
              </Text>
            </ProgressRing>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="title3">{t("home.today")}</Text>
              <Text variant="footnote" tone="muted">
                {todays.length === 0 ? t("tasks.noDate") : todays.map((x) => x.title).slice(0, 2).join(" · ")}
              </Text>
            </View>
          </Card>
          {todays.length > 0 ? (
            <Card style={{ paddingVertical: 4 }}>
              {todays.map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
            </Card>
          ) : null}
          {upcoming.length > 0 ? (
            <Card style={{ paddingVertical: 4 }}>
              {upcoming.map((task) => (
                <TaskRow key={task.id} task={task} />
              ))}
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
