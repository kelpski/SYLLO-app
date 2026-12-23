/**
 * Quick add (natural language + manual). Text is parsed by the server (`/tasks/parse`, AI when
 * configured) or, offline / when unavailable, on the device with the shared date/duration
 * resolvers. The student always reviews the draft before it is saved through the offline queue.
 */
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import type { TaskType } from "@syllo/types";
import { addDaysLocal } from "@syllo/utils";
import { Plus, Sparkles, Wand } from "lucide-react-native";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";

import { ChipRow } from "@/components/common/Chips";
import { Button, Sheet, Text, useToast, type SheetRef } from "@/components/ui";
import { isApiError } from "@/lib/api";
import { useSubjects, useTimeZone, useToday } from "@/lib/data/hooks";
import { createTask, deleteTask } from "@/lib/data/mutations";
import { useI18n } from "@/lib/i18n";
import { useSyncEngine, useSyncStatus } from "@/lib/offline/OfflineProvider";
import { parseLocally, type TaskDraft } from "@/lib/tasks/parse";
import { parseWithServer } from "@/lib/tasks/parseServer";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, subjectVariant, typeScale } from "@/theme/tokens";

interface QuickAddContextValue {
  open: (initialText?: unknown) => void;
}

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const sheet = useRef<SheetRef>(null);
  const [seed, setSeed] = useState<{ text: string; n: number }>({ text: "", n: 0 });
  const open = useCallback((initialText?: unknown) => {
    // Guard: also used directly as an onPress handler (receives an event).
    setSeed((s) => ({ text: typeof initialText === "string" ? initialText : "", n: s.n + 1 }));
    sheet.current?.present();
  }, []);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <QuickAddContext.Provider value={value}>
      {children}
      <QuickAddSheet key={seed.n} sheetRef={sheet} initialText={seed.text} />
    </QuickAddContext.Provider>
  );
}

export function useQuickAdd(): QuickAddContextValue {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error("useQuickAdd must be used inside <QuickAddProvider>.");
  return ctx;
}

const TYPES: TaskType[] = ["homework", "test", "exam", "presentation", "research_project", "reading", "revision", "assignment", "personal"];
const ESTIMATES = [15, 30, 45, 60, 90, 120];

function QuickAddSheet({ sheetRef, initialText }: { sheetRef: React.RefObject<SheetRef | null>; initialText: string }) {
  const { t, intlLocale } = useI18n();
  const { colors, scheme } = useTheme();
  const engine = useSyncEngine();
  const sync = useSyncStatus();
  const toast = useToast();
  const tz = useTimeZone();
  const today = useToday();
  const subjects = useSubjects();
  const [text, setText] = useState(initialText);
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [parsing, setParsing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setText("");
    setDraft(null);
    setNote(null);
    setError(null);
  };

  const parse = async () => {
    const clean = text.trim();
    if (!clean) {
      setError(t("mobile.quickAdd.titleRequired"));
      return;
    }
    setParsing(true);
    setError(null);
    try {
      setDraft(await parseWithServer(clean));
      setNote(null);
    } catch (e) {
      // Offline / server unavailable / not configured → on-device parser (honestly labelled).
      setDraft(parseLocally(clean, { now: new Date(), timeZone: tz, subjects: subjects.data ?? [] }));
      setNote(isApiError(e) && e.code === "offline" ? t("mobile.quickAdd.parsedOffline") : t("mobile.quickAdd.parsedOnDevice"));
    } finally {
      setParsing(false);
    }
  };

  const manual = () => {
    setDraft({ title: text.trim(), dueDate: today, dueTime: null, estimatedMinutes: null, subjectId: null, taskType: "homework", origin: "manual" });
    setNote(null);
  };

  const save = async () => {
    if (!engine || !draft) return;
    if (!draft.title.trim()) {
      setError(t("mobile.quickAdd.titleRequired"));
      return;
    }
    const m = await createTask(engine, {
      title: draft.title.trim().slice(0, 300),
      due_date: draft.dueDate,
      due_time: draft.dueTime,
      estimated_minutes: draft.estimatedMinutes,
      subject_id: draft.subjectId,
      task_type: draft.taskType,
      source: draft.origin === "ai" || draft.origin === "server" ? "natural_language" : "manual",
    });
    sheetRef.current?.dismiss();
    reset();
    toast.show({
      message: sync.online ? t("mobile.quickAdd.added") : t("mobile.quickAdd.addedOffline"),
      tone: "success",
      action: {
        label: t("common.actions.undo"),
        onPress: () => {
          void (async () => {
            if (!(await engine.queue.cancel(m.id))) await deleteTask(engine, { id: m.entityId });
          })();
        },
      },
    });
  };

  const dueOptions = [
    { value: today, label: t("common.time.today") },
    { value: addDaysLocal(today, 1), label: t("common.time.tomorrow") },
    ...(draft?.dueDate && draft.dueDate !== today && draft.dueDate !== addDaysLocal(today, 1)
      ? [{ value: draft.dueDate, label: new Date(`${draft.dueDate}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) }]
      : []),
    { value: null, label: t("common.time.noDate") },
  ];

  const inputStyle = [
    typeScale.body,
    { color: colors.text, backgroundColor: colors.backgroundMuted, borderRadius: radii.md, borderWidth: 1, borderColor: error ? colors.danger : colors.border, paddingHorizontal: 14, paddingVertical: 14 },
  ];

  return (
    <Sheet ref={sheetRef} onDismiss={reset} accessibilityLabel={t("tasks.actions.quickAdd")}>
      <View style={{ gap: 14 }}>
        <Text variant="title3">{t("tasks.actions.quickAdd")}</Text>
        {!draft ? (
          <>
            <BottomSheetTextInput
              value={text}
              onChangeText={(v) => {
                setText(v);
                if (error) setError(null);
              }}
              placeholder={t("tasks.actions.quickAddPlaceholder")}
              placeholderTextColor={colors.textSubtle}
              accessibilityLabel={t("tasks.actions.quickAddPlaceholder")}
              autoFocus
              multiline
              returnKeyType="done"
              blurOnSubmit
              onSubmitEditing={() => void parse()}
              maxLength={500}
              style={inputStyle}
            />
            {error ? <Text variant="footnote" tone="danger">{error}</Text> : null}
            <Button title={t("mobile.quickAdd.understand")} icon={Wand} loading={parsing} onPress={() => void parse()} fullWidth haptic="press" />
            <Button title={t("mobile.quickAdd.manual")} variant="ghost" onPress={manual} />
          </>
        ) : (
          <>
            {note ? (
              <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                <Sparkles size={14} color={colors.textMuted} />
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>{note}</Text>
              </View>
            ) : draft.origin === "ai" ? (
              <Text variant="caption" style={{ color: colors.aiText }}>{t("mobile.quickAdd.parsedByAi")}</Text>
            ) : null}
            <BottomSheetTextInput
              value={draft.title}
              onChangeText={(v) => setDraft({ ...draft, title: v })}
              accessibilityLabel={t("mobile.quickAdd.titleLabel")}
              placeholder={t("mobile.quickAdd.titleLabel")}
              placeholderTextColor={colors.textSubtle}
              maxLength={300}
              style={inputStyle}
            />
            {error ? <Text variant="footnote" tone="danger">{error}</Text> : null}
            <Text variant="footnote" tone="muted">{t("mobile.quickAdd.due")}</Text>
            <ChipRow value={draft.dueDate} onChange={(v) => setDraft({ ...draft, dueDate: v })} options={dueOptions} />
            {(subjects.data ?? []).length > 0 ? (
              <>
                <Text variant="footnote" tone="muted">{t("mobile.quickAdd.subject")}</Text>
                <ChipRow
                  value={draft.subjectId}
                  onChange={(v) => setDraft({ ...draft, subjectId: v })}
                  options={[
                    { value: null, label: t("common.states.none") },
                    ...(subjects.data ?? []).map((s) => ({ value: s.id, label: s.short_name ?? s.name, color: subjectVariant(s.color, scheme, s.name).solid })),
                  ]}
                />
              </>
            ) : null}
            <Text variant="footnote" tone="muted">{t("mobile.quickAdd.type")}</Text>
            <ChipRow value={draft.taskType} onChange={(v) => setDraft({ ...draft, taskType: v })} options={TYPES.map((ty) => ({ value: ty, label: t(`tasks.types.${ty}`) }))} />
            <Text variant="footnote" tone="muted">{t("mobile.quickAdd.estimate")}</Text>
            <ChipRow
              value={draft.estimatedMinutes}
              onChange={(v) => setDraft({ ...draft, estimatedMinutes: v })}
              options={[{ value: null, label: t("mobile.quickAdd.estimateAuto") }, ...ESTIMATES.map((m) => ({ value: m, label: t("common.duration.minutesShort", { minutes: m }) }))]}
            />
            <Button title={t("common.actions.add")} icon={Plus} onPress={() => void save()} fullWidth haptic="press" />
            <Button title={t("common.actions.back")} variant="ghost" onPress={() => setDraft(null)} />
          </>
        )}
      </View>
    </Sheet>
  );
}
