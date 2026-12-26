/** Import review: edit / deselect candidates, merge duplicates, then confirm (or discard). */
import type { ImportCandidateRow } from "@syllo/database";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, TextInput, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { ChipRow } from "@/components/common/Chips";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, Checkbox, Text, useToast } from "@/components/ui";
import { useSubjects, useTasks } from "@/lib/data/hooks";
import { cancelImport, confirmImport, getImport, type CandidateDecision } from "@/lib/import/api";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

type Edit = { selected: boolean; title: string; due_date: string | null; subject_id: string | null; merge: boolean };

export default function ImportReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, intlLocale } = useI18n();
  const { colors } = useTheme();
  const toast = useToast();
  const subjects = useSubjects();
  const tasks = useTasks();
  const [state, setState] = useState<{ loading: boolean; error: unknown; status?: string; candidates: ImportCandidateRow[] }>({ loading: true, error: null, candidates: [] });
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const r = await getImport(id);
      setState({ loading: false, error: null, status: r.batch.status, candidates: r.candidates });
      setEdits((prev) => {
        const next = { ...prev };
        for (const c of r.candidates)
          next[c.id] ??= { selected: c.selected, title: c.title ?? "", due_date: c.due_date, subject_id: c.subject_id, merge: !!c.duplicate_of_task_id && (c.duplicate_score ?? 0) >= 0.85 };
        return next;
      });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  // Extraction runs on the server; poll while it is processing.
  useEffect(() => {
    if (state.status !== "processing" && state.status !== "uploaded") return;
    const h = setTimeout(() => void load(), 2500);
    return () => clearTimeout(h);
  }, [state.status, load]);

  const confirm = async () => {
    if (!id) return;
    setBusy(true);
    try {
      const decisions: CandidateDecision[] = state.candidates.map((c) => {
        const e = edits[c.id]!;
        return {
          id: c.id,
          selected: e.selected,
          edits: { title: e.title.trim() || c.title || "", due_date: e.due_date, subject_id: e.subject_id },
          ...(e.merge && c.duplicate_of_task_id ? { mergeIntoTaskId: c.duplicate_of_task_id } : {}),
        };
      });
      await confirmImport(id, decisions);
      toast.show({ message: t("mobile.import.done", { count: decisions.filter((d) => d.selected).length }), tone: "success" });
      router.back();
    } catch (error) {
      setState((s) => ({ ...s, error }));
    } finally {
      setBusy(false);
    }
  };

  if (state.loading || state.status === "processing" || state.status === "uploaded") {
    return (
      <Screen edgeTop={false}>
        <Stack.Screen options={{ title: t("mobile.import.review") }} />
        <View style={{ alignItems: "center", gap: 12, paddingTop: 40 }}>
          <ActivityIndicator color={colors.primary} />
          <Text variant="body" tone="muted">{t("mobile.import.reading")}</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t("mobile.import.review") }} />
      {state.error ? <ApiStateNotice error={state.error} onRetry={() => void load()} /> : null}
      {state.status === "failed" ? <Text variant="body" tone="danger">{t("mobile.import.failed")}</Text> : null}
      {state.candidates.length === 0 && !state.error ? <Text variant="body" tone="muted">{t("mobile.import.nothingFound")}</Text> : null}
      {state.candidates.map((c) => {
        const e = edits[c.id];
        if (!e) return null;
        const set = (p: Partial<Edit>) => setEdits((all) => ({ ...all, [c.id]: { ...e, ...p } }));
        const dup = c.duplicate_of_task_id ? tasks.byId.get(c.duplicate_of_task_id) : undefined;
        return (
          <Card key={c.id} style={{ gap: 10, opacity: e.selected ? 1 : 0.6 }}>
            <Checkbox checked={e.selected} onChange={(v) => set({ selected: v })} label={t("mobile.import.include")} celebrate={false} />
            <TextInput value={e.title} onChangeText={(v) => set({ title: v })} accessibilityLabel={t("mobile.quickAdd.titleLabel")} style={[typeScale.bodyStrong, { color: colors.text, padding: 10, borderRadius: radii.md, backgroundColor: colors.backgroundMuted }]} />
            {c.missing_fields.length ? <Text variant="caption" tone="warning">{t("mobile.import.missing", { fields: c.missing_fields.join(", ") })}</Text> : null}
            <Text variant="footnote" tone="muted">
              {e.due_date ? new Date(`${e.due_date}T12:00:00Z`).toLocaleDateString(intlLocale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : t("common.time.noDate")}
              {c.subject_name && !e.subject_id ? ` · ${c.subject_name}` : ""}
              {c.confidence != null ? ` · ${t("mobile.import.confidence", { percent: Math.round(c.confidence * 100) })}` : ""}
            </Text>
            {(subjects.data ?? []).length ? (
              <ChipRow value={e.subject_id} onChange={(v) => set({ subject_id: v })} options={[{ value: null, label: t("common.states.none") }, ...(subjects.data ?? []).map((s) => ({ value: s.id, label: s.short_name ?? s.name }))]} />
            ) : null}
            {c.original_instructions ? (
              <View style={{ padding: 10, borderRadius: radii.sm, backgroundColor: colors.backgroundMuted }}>
                <Text variant="caption" tone="muted">{t("tasks.details.originalInstructions")}</Text>
                <Text variant="footnote" selectable>{c.original_instructions}</Text>
              </View>
            ) : null}
            {dup ? <Checkbox checked={e.merge} onChange={(v) => set({ merge: v })} label={t("mobile.import.mergeInto", { title: dup.title })} celebrate={false} /> : null}
          </Card>
        );
      })}
      {state.candidates.length ? <Button title={t("common.actions.confirm")} loading={busy} onPress={() => void confirm()} fullWidth /> : null}
      <Button
        title={t("common.actions.discard")}
        variant="ghost"
        onPress={() => {
          if (!id) return router.back();
          cancelImport(id).then(
            () => router.back(),
            () => toast.show({ message: t("mobile.import.discardFailed"), tone: "error" }),
          );
        }}
      />
    </Screen>
  );
}
