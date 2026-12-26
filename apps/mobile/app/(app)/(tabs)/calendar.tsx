/**
 * Calendar: day / 3-day / week (time grid, drag flexible sessions), month, agenda and the
 * weekly timetable. Moving a session is queued offline with Undo; "Replan" asks the server for
 * a rescheduling proposal (Accept / View / Keep / Undo).
 */
import { addDaysLocal, addMonthsLocal, localDateParts, startOfWeekLocal } from "@syllo/utils";
import { router } from "expo-router";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Wand } from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { ChipRow } from "@/components/common/Chips";
import { TimeGrid } from "@/components/calendar/TimeGrid";
import { Screen } from "@/components/layout/Screen";
import { ScreenHeader } from "@/components/layout/ScreenHeader";
import { ProposalSheet, type ProposalSheetRef } from "@/components/planning/ProposalSheet";
import { Card, EmptyState, IconButton, OfflineBanner, SkeletonCard, Text, useToast } from "@/components/ui";
import { useLessons, useNow, usePreferences, useSessions, useSubjects, useTimeZone, useToday } from "@/lib/data/hooks";
import { moveSession } from "@/lib/data/mutations";
import { useI18n } from "@/lib/i18n";
import { useSyncEngine } from "@/lib/offline/OfflineProvider";
import type { CalendarItem } from "@/lib/planning/mappers";
import { useCalendarItems } from "@/lib/planning/useTodayData";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { hhmm } from "@/lib/time";
import { radii, subjectVariant } from "@/theme/tokens";

type View_ = "day" | "3day" | "week" | "month" | "agenda" | "timetable";

export default function Calendar() {
  const { t, intlLocale } = useI18n();
  const { scheme } = useTheme();
  const { width } = useWindowDimensions();
  const tz = useTimeZone();
  const today = useToday();
  const now = useNow(60_000);
  const prefs = usePreferences();
  const engine = useSyncEngine();
  const toast = useToast();
  const proposal = useRef<ProposalSheetRef>(null);
  const [view, setView] = useState<View_>("day");
  const [anchor, setAnchor] = useState(today);
  const weekStart = prefs.data?.week_start ?? 1;

  const range = useMemo(() => {
    if (view === "day") return { from: anchor, days: 1 };
    if (view === "3day") return { from: anchor, days: 3 };
    if (view === "week" || view === "timetable") return { from: startOfWeekLocal(anchor, weekStart), days: 7 };
    if (view === "agenda") return { from: anchor, days: 14 };
    const p = localDateParts(anchor);
    const first = `${p.year}-${String(p.month).padStart(2, "0")}-01`;
    return { from: startOfWeekLocal(first, weekStart), days: 42 };
  }, [view, anchor, weekStart]);

  const cal = useCalendarItems(range.from, range.days);
  const sessions = useSessions(range.from, range.days);
  const lessons = useLessons();
  const subjects = useSubjects();

  const step = (dir: -1 | 1) => {
    if (view === "month") setAnchor(addMonthsLocal(anchor, dir));
    else setAnchor(addDaysLocal(anchor, dir * (view === "day" ? 1 : view === "3day" ? 3 : view === "agenda" ? 14 : 7)));
  };

  const onMove = (item: CalendarItem, start: Date, end: Date) => {
    const row = sessions.sessions.find((s) => s.id === item.sourceId);
    if (!engine || !row) return;
    const prevStart = new Date(row.starts_at);
    const prevEnd = new Date(row.ends_at);
    void moveSession(engine, row, start, end).then((m) => {
      toast.show({
        message: t("mobile.calendar.moved", { time: `${start.toLocaleDateString(intlLocale, { weekday: "short", timeZone: tz })} ${hhmm(start, tz, intlLocale)}` }),
        tone: "success",
        action: {
          label: t("common.actions.undo"),
          onPress: () => {
            void (async () => {
              if (!(await engine.queue.cancel(m.id))) await moveSession(engine, { id: row.id, version: row.version + 1 }, prevStart, prevEnd);
            })();
          },
        },
      });
    });
  };

  const title =
    view === "month"
      ? new Date(`${anchor}T12:00:00Z`).toLocaleDateString(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" })
      : new Date(`${range.from}T12:00:00Z`).toLocaleDateString(intlLocale, { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <Screen withTabBar onRefresh={() => void cal.refresh()} refreshing={false}>
      <ScreenHeader
        title={t("nav.calendar")}
        right={
          <View style={{ flexDirection: "row", gap: 4 }}>
            <IconButton icon={Wand} accessibilityLabel={t("mobile.calendar.replan")} onPress={() => proposal.current?.open("manual")} />
            <IconButton icon={CalendarPlus} variant="filled" accessibilityLabel={t("dashboard.quickActions.addEvent")} onPress={() => router.push({ pathname: "/calendar/new", params: { date: anchor } })} />
          </View>
        }
      />
      <ChipRow
        value={view}
        onChange={setView}
        options={[
          { value: "day", label: t("calendar.views.day") },
          { value: "3day", label: t("calendar.views.threeDay") },
          { value: "week", label: t("calendar.views.week") },
          { value: "month", label: t("calendar.views.month") },
          { value: "agenda", label: t("calendar.views.agenda") },
          { value: "timetable", label: t("mobile.calendar.timetable") },
        ]}
      />
      {view !== "timetable" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <IconButton icon={ChevronLeft} accessibilityLabel={t("common.a11y.previous")} onPress={() => step(-1)} />
          <Text variant="h4" style={{ flex: 1, textAlign: "center" }}>{title}</Text>
          <IconButton icon={ChevronRight} accessibilityLabel={t("common.a11y.next")} onPress={() => step(1)} />
          {anchor !== today ? (
            <Pressable accessibilityRole="button" onPress={() => setAnchor(today)} hitSlop={8}>
              <Text variant="callout" tone="primary">{t("common.time.today")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <OfflineBanner />
      {cal.loading && cal.items.length === 0 ? (
        <SkeletonCard />
      ) : cal.error && cal.items.length === 0 ? (
        <ApiStateNotice error={cal.error} onRetry={() => void cal.refresh()} />
      ) : view === "day" || view === "3day" || view === "week" ? (
        <>
          <DayHeaders from={range.from} days={range.days} width={width - 40} today={today} />
          <AllDayStrip items={cal.items} from={range.from} days={range.days} />
          <Card padded={false} style={{ overflow: "hidden" }}>
            <TimeGrid fromDate={range.from} days={range.days} items={cal.items} now={now} width={width - 42} onMove={onMove} />
          </Card>
          <Text variant="caption" tone="subtle" align="center">{t("mobile.calendar.dragHint")}</Text>
        </>
      ) : view === "month" ? (
        <MonthGrid from={range.from} anchor={anchor} today={today} items={cal.items} onPick={(d) => { setAnchor(d); setView("day"); }} />
      ) : view === "agenda" ? (
        <Agenda items={cal.items} from={range.from} days={range.days} />
      ) : (lessons.data ?? []).length === 0 ? (
        <EmptyState icon={CalendarDays} title={t("mobile.calendar.noTimetable")} body={t("onboarding.steps.timetable.subtitle")} action={{ label: t("onboarding.steps.timetable.fromScreenshot"), onPress: () => router.push("/import") }} />
      ) : (
        [1, 2, 3, 4, 5, 6, 7].map((wd) => {
          const list = (lessons.data ?? []).filter((l) => l.weekday === wd);
          if (!list.length) return null;
          return (
            <Card key={wd} style={{ gap: 8 }}>
              <Text variant="h4">{new Date(Date.UTC(2024, 0, wd)).toLocaleDateString(intlLocale, { weekday: "long", timeZone: "UTC" })}</Text>
              {list.map((l) => {
                const s = l.subject_id ? subjects.byId.get(l.subject_id) : undefined;
                return (
                  <View key={l.id} style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                    <Text variant="caption" tone="muted" tabular style={{ width: 92 }}>{l.start_time.slice(0, 5)}–{l.end_time.slice(0, 5)}</Text>
                    <View style={{ width: 4, height: 22, borderRadius: 2, backgroundColor: subjectVariant(s?.color, scheme, s?.name ?? "").solid }} />
                    <Text variant="callout" style={{ flex: 1 }}>{s?.name ?? l.title ?? ""}</Text>
                    {l.room ? <Text variant="caption" tone="muted">{l.room}</Text> : null}
                  </View>
                );
              })}
            </Card>
          );
        })
      )}
      <ProposalSheet ref={proposal} />
    </Screen>
  );
}

function DayHeaders({ from, days, width, today }: { from: string; days: number; width: number; today: string }) {
  const { intlLocale } = useI18n();
  const { colors } = useTheme();
  const col = (width - 44) / days;
  return (
    <View style={{ flexDirection: "row", paddingLeft: 44 }}>
      {Array.from({ length: days }, (_, i) => {
        const d = addDaysLocal(from, i);
        const isToday = d === today;
        return (
          <View key={d} style={{ width: col, alignItems: "center" }}>
            <Text variant="caption" tone="muted">{new Date(`${d}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "short", timeZone: "UTC" })}</Text>
            <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: isToday ? colors.primary : "transparent" }}>
              <Text variant="callout" style={{ color: isToday ? colors.onPrimary : colors.text }} tabular>{localDateParts(d).day}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function AllDayStrip({ items, from, days }: { items: CalendarItem[]; from: string; days: number }) {
  const tz = useTimeZone();
  const { colors } = useTheme();
  const last = addDaysLocal(from, days - 1);
  const allDay = items.filter((i) => {
    if (!(i.allDay || (i.kind === "deadline" && i.allDay))) return false;
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(i.start);
    return d >= from && d <= last;
  });
  if (!allDay.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {allDay.slice(0, 8).map((i) => (
        <Pressable
          key={i.id}
          accessibilityRole="button"
          onPress={() => i.taskId && router.push({ pathname: "/tasks/[id]", params: { id: i.taskId } })}
          style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill, backgroundColor: i.kind === "deadline" ? colors.urgentSoft : colors.primarySoft }}
        >
          <Text variant="caption" style={{ color: i.kind === "deadline" ? colors.urgentText : colors.primaryText }} numberOfLines={1}>{i.title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function MonthGrid({ from, anchor, today, items, onPick }: { from: string; anchor: string; today: string; items: CalendarItem[]; onPick: (d: string) => void }) {
  const { intlLocale } = useI18n();
  const tz = useTimeZone();
  const { colors } = useTheme();
  const month = localDateParts(anchor).month;
  const counts = new Map<string, { deadlines: number; other: number }>();
  for (const i of items) {
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(i.start);
    const c = counts.get(d) ?? { deadlines: 0, other: 0 };
    if (i.kind === "deadline") c.deadlines++;
    else if (i.kind !== "lesson") c.other++;
    counts.set(d, c);
  }
  return (
    <Card style={{ gap: 6 }}>
      <View style={{ flexDirection: "row" }}>
        {Array.from({ length: 7 }, (_, i) => (
          <Text key={addDaysLocal(from, i)} variant="caption" tone="muted" align="center" style={{ flex: 1 }}>
            {new Date(`${addDaysLocal(from, i)}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "narrow", timeZone: "UTC" })}
          </Text>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, w) => (
        <View key={addDaysLocal(from, w * 7)} style={{ flexDirection: "row" }}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDaysLocal(from, w * 7 + i);
            const p = localDateParts(d);
            const c = counts.get(d);
            const inMonth = p.month === month;
            return (
              <Pressable key={d} accessibilityRole="button" accessibilityLabel={d} onPress={() => onPick(d)} style={{ flex: 1, alignItems: "center", paddingVertical: 6, gap: 3, opacity: inMonth ? 1 : 0.35 }}>
                <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: d === today ? colors.primary : "transparent" }}>
                  <Text variant="callout" tabular style={{ color: d === today ? colors.onPrimary : colors.text }}>{p.day}</Text>
                </View>
                <View style={{ flexDirection: "row", gap: 2, height: 5 }}>
                  {c?.deadlines ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.urgent }} /> : null}
                  {c?.other ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.primary }} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </Card>
  );
}

function Agenda({ items, from, days }: { items: CalendarItem[]; from: string; days: number }) {
  const { t, intlLocale } = useI18n();
  const tz = useTimeZone();
  const groups = Array.from({ length: days }, (_, i) => addDaysLocal(from, i))
    .map((d) => ({ d, list: items.filter((i) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(i.start) === d && i.kind !== "lesson") }))
    .filter((g) => g.list.length);
  if (!groups.length) return <EmptyState icon={CalendarDays} title={t("calendar.empty")} />;
  return (
    <>
      {groups.map((g) => (
        <Card key={g.d} style={{ gap: 8 }}>
          <Text variant="h4">{new Date(`${g.d}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</Text>
          {g.list.map((i) => (
            <Pressable key={i.id} accessibilityRole="button" onPress={() => i.taskId && router.push({ pathname: "/tasks/[id]", params: { id: i.taskId } })} style={{ flexDirection: "row", gap: 10 }}>
              <Text variant="caption" tone="muted" tabular style={{ width: 48 }}>{i.allDay ? t("common.time.allDay") : hhmm(i.start, tz, intlLocale)}</Text>
              <Text variant="callout" style={{ flex: 1 }}>{i.title}</Text>
              <Text variant="caption" tone="subtle">{t(`mobile.calendar.kind.${i.kind}`)}</Text>
            </Pressable>
          ))}
        </Card>
      ))}
    </>
  );
}
