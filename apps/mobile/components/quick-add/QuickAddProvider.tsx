/**
 * Quick add: a bottom sheet that creates a task through the offline queue (works offline,
 * syncs later) with an Undo toast. Opened from the floating "+" button or empty states.
 */
import * as Crypto from "expo-crypto";
import { Plus } from "lucide-react-native";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { BottomSheetTextInput } from "@gorhom/bottom-sheet";

import { Button, SegmentedControl, Sheet, Text, useToast, type SheetRef } from "@/components/ui";
import { addDays, toLocalISODate } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { useSyncEngine, useSyncStatus } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

type Due = "today" | "tomorrow" | "none";

interface QuickAddContextValue {
  open: () => void;
}

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const sheet = useRef<SheetRef>(null);
  const open = useCallback(() => sheet.current?.present(), []);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <QuickAddContext.Provider value={value}>
      {children}
      <QuickAddSheet sheetRef={sheet} />
    </QuickAddContext.Provider>
  );
}

export function useQuickAdd(): QuickAddContextValue {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error("useQuickAdd must be used inside <QuickAddProvider>.");
  return ctx;
}

function QuickAddSheet({ sheetRef }: { sheetRef: React.RefObject<SheetRef | null> }) {
  const t = useT();
  const { colors } = useTheme();
  const engine = useSyncEngine();
  const status = useSyncStatus();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<Due>("today");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setTitle("");
    setDue("today");
    setError(null);
  };

  const submit = async () => {
    const clean = title.trim();
    if (!clean) {
      setError(t("quickAdd.titleRequired"));
      return;
    }
    if (!engine) return;
    setSaving(true);
    try {
      const now = new Date();
      const dueDate = due === "today" ? toLocalISODate(now) : due === "tomorrow" ? toLocalISODate(addDays(now, 1)) : null;
      const entityId = Crypto.randomUUID();
      // TODO(stage2): payload shape from `@syllo/types` task create schema; type picker.
      const m = await engine.enqueue({
        entity: "task",
        entityId,
        op: "create",
        payload: { title: clean, due_date: dueDate, task_type: "homework", status: "todo", source: "manual" },
      });
      sheetRef.current?.dismiss();
      reset();
      toast.show({
        message: status.online ? t("quickAdd.added") : t("quickAdd.addedOffline"),
        tone: "success",
        action: {
          label: t("common.undo"),
          onPress: () => {
            void (async () => {
              const cancelled = await engine.queue.cancel(m.id);
              // Already sent: undo by deleting it (also queued, so it works offline).
              if (!cancelled) await engine.enqueue({ entity: "task", entityId, op: "delete", payload: {} });
              toast.show({ message: t("quickAdd.undone") });
            })();
          },
        },
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet ref={sheetRef} onDismiss={reset} accessibilityLabel={t("quickAdd.title")}>
      <View style={{ gap: 16 }}>
        <Text variant="title3">{t("quickAdd.title")}</Text>
        <View style={{ gap: 6 }}>
          <BottomSheetTextInput
            value={title}
            onChangeText={(v) => {
              setTitle(v);
              if (error) setError(null);
            }}
            placeholder={t("quickAdd.placeholder")}
            placeholderTextColor={colors.textSubtle}
            accessibilityLabel={t("quickAdd.placeholder")}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
            maxLength={200}
            style={[
              typeScale.body,
              {
                color: colors.text,
                backgroundColor: colors.backgroundMuted,
                borderRadius: radii.md,
                borderWidth: 1,
                borderColor: error ? colors.danger : colors.border,
                paddingHorizontal: 14,
                paddingVertical: 14,
              },
            ]}
          />
          {error ? (
            <Text variant="footnote" tone="danger">
              {error}
            </Text>
          ) : null}
        </View>
        <SegmentedControl<Due>
          value={due}
          onChange={setDue}
          options={[
            { value: "today", label: t("quickAdd.today") },
            { value: "tomorrow", label: t("quickAdd.tomorrow") },
            { value: "none", label: t("quickAdd.noDate") },
          ]}
        />
        <Button title={t("quickAdd.cta")} icon={Plus} haptic="press" loading={saving} onPress={() => void submit()} fullWidth />
      </View>
    </Sheet>
  );
}
