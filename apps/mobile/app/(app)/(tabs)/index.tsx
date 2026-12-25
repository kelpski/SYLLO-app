/**
 * Home dashboard (spec §6): greeting header with notification centre + sync status, daily
 * overview with predicted finish, recommendation (Start now / Adjust plan / Remind me later /
 * Explain), priorities (swipe to complete / postpone), next lesson countdown, upcoming tests,
 * today's timeline with a now line, quick actions and an all-done celebration. Sections can be
 * reordered or hidden (stored in `user_preferences.dashboard_layout`).
 */
import { updateUserPreferences } from "@syllo/database";
import { greetingKeyFor, hourInZone } from "@syllo/i18n";
import { router } from "expo-router";
import { ArrowDown, ArrowUp, Bell, Eye, EyeOff, SlidersHorizontal } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import {
  AllDoneCelebration,
  AssessmentsRow,
  NextLessonCard,
  OverviewCard,
  PrioritiesSection,
  PriorityExplanation,
  QuickActions,
  RecommendationCard,
  TimelineSection,
} from "@/components/home/HomeSections";
import { Screen } from "@/components/layout/Screen";
import { ProposalSheet, type ProposalSheetRef } from "@/components/planning/ProposalSheet";
import { useQuickAdd } from "@/components/quick-add/QuickAddProvider";
import { SyncStatusPill } from "@/components/SyncStatusPill";
import { Button, IconButton, OfflineBanner, Sheet, SkeletonCard, Text, useToast, type SheetRef } from "@/components/ui";
import { useAuth, useDisplayName } from "@/lib/auth/AuthProvider";
import { useNotificationsInbox, useNow, usePreferences, useTasks, useTimeZone } from "@/lib/data/hooks";
import { invalidate } from "@/lib/data/queryBus";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { getPermission, requestPermission, scheduleLocal } from "@/lib/notifications/device";
import {
  DASHBOARD_SECTIONS,
  moveSection,
  resolveDashboardLayout,
  serializeDashboardLayout,
  toggleSection,
  visibleSections,
  type DashboardLayout,
  type DashboardSection,
} from "@/lib/planning/dashboardLayout";
import { useTodayModel } from "@/lib/planning/useTodayData";
import { getSupabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { palette } from "@/theme/tokens";

export default function Home() {
  const { t, intlLocale } = useI18n();
  const { colors } = useTheme();
  const tz = useTimeZone();
  const now = useNow(30_000);
  const name = useDisplayName();
  const { profile } = useAuth();
  const toast = useToast();
  const { open: openQuickAdd } = useQuickAdd();
  const { model, loading, error, refresh, fromCache } = useTodayModel();
  const prefs = usePreferences();
  const inbox = useNotificationsInbox();
  const { byId } = useTasks();
  const proposal = useRef<ProposalSheetRef>(null);
  const explainSheet = useRef<SheetRef>(null);
  const customizeSheet = useRef<SheetRef>(null);
  const [explainId, setExplainId] = useState<string | null>(null);
  const [draftLayout, setDraftLayout] = useState<DashboardLayout | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const layout = useMemo(() => resolveDashboardLayout(prefs.data?.dashboard_layout), [prefs.data?.dashboard_layout]);
  const sections = visibleSections(layout);
  const hour = hourInZone(now, tz);
  const greeting = t(greetingKeyFor(hour, { withName: !!name }), { name: name ?? "" });
  const unread = (inbox.data ?? []).filter((n) => !n.read_at).length;

  const startFocus = (taskId: string | null) => {
    haptics.press();
    router.push(taskId ? { pathname: "/focus", params: { taskId } } : "/focus");
  };

  const remindLater = async (taskId: string) => {
    let perm = await getPermission();
    if (perm === "undetermined") perm = await requestPermission();
    if (perm !== "granted") {
      toast.show({ message: t("onboarding.steps.notifications.permissionDenied"), tone: "error" });
      return;
    }
    const task = byId.get(taskId);
    await scheduleLocal({
      identifier: `remind:${taskId}:${Date.now()}`,
      title: t("dashboard.recommendation.title"),
      body: task?.title ?? "",
      fireAt: new Date(Date.now() + 60 * 60_000),
      data: { url: `werloo://tasks/${taskId}`, taskId, category: "preparation_recommendation" },
      categoryIdentifier: "task",
    });
    toast.show({ message: t("mobile.home.remindScheduled"), tone: "success" });
  };

  const saveLayout = async (next: DashboardLayout) => {
    const db = getSupabase();
    if (!db) return;
    try {
      await updateUserPreferences(db, { dashboard_layout: serializeDashboardLayout(next, prefs.data?.dashboard_layout) as never });
      invalidate("preferences");
      customizeSheet.current?.dismiss();
    } catch {
      toast.show({ message: t("mobile.home.layoutSaveFailed"), tone: "error" });
    }
  };

  const render = (s: DashboardSection) => {
    if (!model) return null;
    switch (s) {
      case "overview":
        return model.allDone ? <AllDoneCelebration completed={model.completedToday} evening={hour >= 17} /> : <OverviewCard model={model} onStart={startFocus} />;
      case "recommendation":
        return model.allDone ? null : (
          <RecommendationCard
            model={model}
            onStart={startFocus}
            onAdjust={() => proposal.current?.open("manual")}
            onRemind={(id) => void remindLater(id)}
            onExplain={(id) => {
              setExplainId(id);
              explainSheet.current?.present();
            }}
          />
        );
      case "priorities":
        return <PrioritiesSection tasks={model.topTasks} />;
      case "nextLesson":
        return <NextLessonCard current={model.currentLesson} next={model.nextLesson} now={now} />;
      case "assessments":
        return <AssessmentsRow tasks={model.upcomingAssessments} model={model} />;
      case "timeline":
        return <TimelineSection items={model.timeline} now={now} />;
      case "quickActions":
        return <QuickActions onAddTask={openQuickAdd} onPlan={() => proposal.current?.open("manual")} />;
    }
  };

  const explained = explainId ? model?.priorityById.get(explainId) : undefined;
  const editing = draftLayout ?? layout;

  return (
    <Screen
      withTabBar
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void refresh().finally(() => setRefreshing(false));
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="overline" tone="muted">
            {now.toLocaleDateString(intlLocale, { weekday: "long", day: "numeric", month: "long", timeZone: tz })}
          </Text>
          <Text variant="title2" numberOfLines={2}>{greeting}</Text>
        </View>
        <View>
          <IconButton icon={Bell} variant="filled" accessibilityLabel={t("common.a11y.notifications")} onPress={() => router.push("/notifications")} />
          {unread > 0 ? (
            <View pointerEvents="none" style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, backgroundColor: colors.urgentSolid, alignItems: "center", justifyContent: "center" }}>
              <Text variant="caption" style={{ color: "#fff", fontSize: 10, lineHeight: 12 }} tabular>{unread > 9 ? "9+" : unread}</Text>
            </View>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("home.openProfile")}
          onPress={() => router.push("/settings")}
          hitSlop={6}
          style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: palette.lavender, opacity: pressed ? 0.7 : 1 })}
        >
          <Text variant="bodyStrong" style={{ color: "#1B1446" }}>{(name ?? "S").slice(0, 1).toUpperCase()}</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <SyncStatusPill />
        {profile?.is_demo ? (
          <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.warningSoft }}>
            <Text variant="caption" style={{ color: colors.warningText }}>{t("settings.demo")}</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        <IconButton icon={SlidersHorizontal} size={36} accessibilityLabel={t("mobile.home.customize")} onPress={() => { setDraftLayout(layout); customizeSheet.current?.present(); }} />
      </View>
      <OfflineBanner />

      {loading && !model ? (
        <>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </>
      ) : !model && error ? (
        <ApiStateNotice error={error} onRetry={() => void refresh()} />
      ) : model ? (
        <View style={{ gap: 18 }}>
          {fromCache ? <Text variant="caption" tone="subtle">{t("mobile.home.showingSaved")}</Text> : null}
          {sections.map((s) => (
            <View key={s}>{render(s)}</View>
          ))}
        </View>
      ) : null}

      <ProposalSheet ref={proposal} />
      <Sheet ref={explainSheet} onDismiss={() => setExplainId(null)}>
        {explained ? (
          <PriorityExplanation result={explained} />
        ) : (
          <Text variant="body" tone="muted">{t("priority.reason.noDeadline")}</Text>
        )}
      </Sheet>
      <Sheet ref={customizeSheet} onDismiss={() => setDraftLayout(null)} accessibilityLabel={t("mobile.home.customize")}>
        <View style={{ gap: 12 }}>
          <Text variant="title3">{t("mobile.home.customize")}</Text>
          {editing.order.map((s, i) => {
            const hidden = editing.hidden.includes(s);
            return (
              <View key={s} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text variant="body" tone={hidden ? "subtle" : "default"} style={{ flex: 1 }}>{t(`mobile.home.section.${s}`)}</Text>
                <IconButton icon={ArrowUp} size={34} disabled={i === 0} accessibilityLabel={t("common.a11y.previous")} onPress={() => setDraftLayout(moveSection(editing, s, -1))} />
                <IconButton icon={ArrowDown} size={34} disabled={i === DASHBOARD_SECTIONS.length - 1} accessibilityLabel={t("common.a11y.next")} onPress={() => setDraftLayout(moveSection(editing, s, 1))} />
                <IconButton icon={hidden ? EyeOff : Eye} size={34} disabled={s === "overview"} accessibilityLabel={t(hidden ? "mobile.home.show" : "mobile.home.hide")} onPress={() => setDraftLayout(toggleSection(editing, s))} />
              </View>
            );
          })}
          <Button title={t("common.actions.save")} onPress={() => void saveLayout(editing)} fullWidth />
        </View>
      </Sheet>
    </Screen>
  );
}
