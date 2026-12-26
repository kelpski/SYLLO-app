/**
 * Time grid for day / 3-day / week views. Lessons, commitments and events are fixed; only
 * flexible, unlocked, planned future study sessions can be dragged (long-press, then drag;
 * snaps to 15 minutes, across days in multi-day views). Reduced motion → no lift animation.
 */
import { addDaysLocal, localDateTimeToInstant } from "@syllo/utils";
import { router } from "expo-router";
import { useMemo } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/ui";
import { useSubjects, useTimeZone } from "@/lib/data/hooks";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import type { CalendarItem } from "@/lib/planning/mappers";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { hhmm } from "@/lib/time";
import { radii, subjectVariant, withAlpha } from "@/theme/tokens";

const HOUR = 56;
const START_HOUR = 6;
const END_HOUR = 24;
const GUTTER = 44;
const SNAP_MIN = 15;

export interface TimeGridProps {
  fromDate: string;
  days: number;
  items: CalendarItem[];
  now: Date;
  width: number;
  onMove: (item: CalendarItem, start: Date, end: Date) => void;
}

function minutesOfDay(d: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

export function TimeGrid({ fromDate, days, items, now, width, onMove }: TimeGridProps) {
  const tz = useTimeZone();
  const { intlLocale } = useI18n();
  const { colors } = useTheme();
  const colWidth = (width - GUTTER) / days;
  const dates = useMemo(() => Array.from({ length: days }, (_, i) => addDaysLocal(fromDate, i)), [fromDate, days]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const i of items) {
      if (i.allDay || i.kind === "deadline") continue;
      const d = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(i.start);
      m.set(d, [...(m.get(d) ?? []), i]);
    }
    return m;
  }, [items, tz]);
  const nowDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const nowTop = ((minutesOfDay(now, tz) - START_HOUR * 60) / 60) * HOUR;

  return (
    <ScrollView style={{ maxHeight: 560 }} contentOffset={{ x: 0, y: Math.max(0, nowTop - 120) }} nestedScrollEnabled>
      <View style={{ height: (END_HOUR - START_HOUR) * HOUR, flexDirection: "row" }}>
        <View style={{ width: GUTTER }}>
          {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
            <Text key={`hour-${START_HOUR + i}`} variant="caption" tone="subtle" tabular style={{ position: "absolute", top: i * HOUR - 7, right: 6 }}>
              {String(START_HOUR + i).padStart(2, "0")}:00
            </Text>
          ))}
        </View>
        {dates.map((date, col) => (
          <View key={date} style={{ width: colWidth, borderLeftWidth: 1, borderColor: colors.border }}>
            {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
              <View key={`hour-${START_HOUR + i}`} style={{ position: "absolute", top: i * HOUR, left: 0, right: 0, height: 1, backgroundColor: withAlpha(colors.border, 0.6) }} />
            ))}
            {(byDay.get(date) ?? []).map((item) => (
              <GridItem
                key={item.id}
                item={item}
                col={col}
                colWidth={colWidth}
                days={days}
                tz={tz}
                locale={intlLocale}
                onDrop={(dCol, dMin) => {
                  const dayShift = dCol;
                  const targetDate = addDaysLocal(date, dayShift);
                  const startMin = minutesOfDay(item.start, tz) + dMin;
                  const dur = (item.end.getTime() - item.start.getTime()) / 60_000;
                  const clamped = Math.max(START_HOUR * 60, Math.min(END_HOUR * 60 - dur, startMin));
                  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
                  const mm = String(clamped % 60).padStart(2, "0");
                  const start = localDateTimeToInstant(targetDate, `${hh}:${mm}`, tz);
                  if (start.getTime() <= Date.now()) return; // never move into the past
                  onMove(item, start, new Date(start.getTime() + dur * 60_000));
                }}
              />
            ))}
            {date === nowDate && nowTop > 0 ? (
              <View pointerEvents="none" style={{ position: "absolute", top: nowTop, left: -4, right: 0, flexDirection: "row", alignItems: "center" }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.urgent }} />
                <View style={{ flex: 1, height: 1.5, backgroundColor: colors.urgent }} />
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function GridItem({
  item,
  col,
  colWidth,
  days,
  tz,
  locale,
  onDrop,
}: {
  item: CalendarItem;
  col: number;
  colWidth: number;
  days: number;
  tz: string;
  locale: string;
  onDrop: (deltaCols: number, deltaMinutes: number) => void;
}) {
  const { colors, scheme, reducedMotion } = useTheme();
  const subjects = useSubjects();
  const startMin = minutesOfDay(item.start, tz);
  const top = ((startMin - START_HOUR * 60) / 60) * HOUR;
  const height = Math.max(22, ((item.end.getTime() - item.start.getTime()) / 3_600_000) * HOUR - 2);
  const subj = item.subjectId ? subjects.byId.get(item.subjectId) : undefined;
  const tint = item.kind === "session" ? colors.primary : subjectVariant(subj?.color ?? item.color, scheme, subj?.name ?? item.title).solid;
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const lifted = useSharedValue(0);

  const pan = Gesture.Pan()
    .enabled(item.movable)
    .activateAfterLongPress(280)
    .onStart(() => {
      lifted.value = reducedMotion ? 1 : withSpring(1);
      scheduleOnRN(haptics.press);
    })
    .onUpdate((e) => {
      tx.value = e.translationX;
      ty.value = Math.round(e.translationY / ((HOUR * SNAP_MIN) / 60)) * ((HOUR * SNAP_MIN) / 60);
    })
    .onEnd((e) => {
      const dCols = Math.max(-col, Math.min(days - 1 - col, Math.round(e.translationX / colWidth)));
      const dMin = Math.round(e.translationY / ((HOUR * SNAP_MIN) / 60)) * SNAP_MIN;
      tx.value = 0;
      ty.value = 0;
      lifted.value = 0;
      if (dCols !== 0 || dMin !== 0) scheduleOnRN(onDrop, dCols, dMin);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: 1 + lifted.value * 0.03 }],
    zIndex: lifted.value > 0 ? 10 : 1,
    shadowOpacity: lifted.value * 0.25,
  }));

  const label = `${item.title} ${hhmm(item.start, tz, locale)}–${hhmm(item.end, tz, locale)}`;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ position: "absolute", top, left: 2, right: 2, height }, style]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => {
            if (item.taskId) router.push({ pathname: "/tasks/[id]", params: { id: item.taskId } });
          }}
          style={{
            flex: 1,
            borderRadius: radii.xs,
            padding: 4,
            backgroundColor: withAlpha(tint, item.kind === "session" ? 0.22 : 0.16),
            borderLeftWidth: 3,
            borderColor: tint,
            borderStyle: item.movable ? "dashed" : "solid",
            overflow: "hidden",
          }}
        >
          <Text variant="caption" numberOfLines={height > 36 ? 2 : 1} style={{ fontWeight: "600" }}>{item.title}</Text>
          {height > 40 ? <Text variant="caption" tone="muted" tabular numberOfLines={1}>{hhmm(item.start, tz, locale)}{item.room ? ` · ${item.room}` : ""}</Text> : null}
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}
