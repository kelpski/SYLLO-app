/**
 * Rescheduling proposal: Accept / View changes / Keep current plan, then Undo. Proposals are
 * computed and applied server-side (`/planning/proposals`) so all devices share one plan.
 */
import { CalendarClock, Check } from "lucide-react-native";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { Button, Sheet, Text, useToast, type SheetRef } from "@/components/ui";
import { useTasks, useTimeZone } from "@/lib/data/hooks";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { applyProposal, requestProposal, undoProposal, type PlanningProposal, type ProposalTrigger } from "@/lib/planning/api";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { hhmm } from "@/lib/time";
import { withContentKeys } from "@syllo/utils";

export interface ProposalSheetRef {
  open: (trigger?: ProposalTrigger) => void;
}

export const ProposalSheet = forwardRef<ProposalSheetRef>(function ProposalSheet(_, ref) {
  const sheet = useRef<SheetRef>(null);
  const { t, tm, intlLocale } = useI18n();
  const tz = useTimeZone();
  const toast = useToast();
  const { colors } = useTheme();
  const { byId } = useTasks();
  const [state, setState] = useState<{ status: "loading" | "ready" | "error" | "applying"; id?: string; proposal?: PlanningProposal; error?: unknown }>({ status: "loading" });
  const [showChanges, setShowChanges] = useState(false);
  const [trigger, setTrigger] = useState<ProposalTrigger>("manual");

  const load = async (tr: ProposalTrigger) => {
    setState({ status: "loading" });
    try {
      const r = await requestProposal(tr);
      setState({ status: "ready", id: r.proposalId, proposal: r.proposal });
    } catch (error) {
      setState({ status: "error", error });
    }
  };

  useImperativeHandle(ref, () => ({
    open(tr = "manual") {
      setTrigger(tr);
      setShowChanges(false);
      sheet.current?.present();
      void load(tr);
    },
  }));

  const p = state.proposal;
  const moves = p?.moves ?? [];
  const creates = p?.creates ?? [];
  const removals = p?.removals ?? [];
  const total = moves.length + creates.length + removals.length;
  const when = (iso: string) => `${new Date(iso).toLocaleDateString(intlLocale, { weekday: "short", timeZone: tz })} ${hhmm(new Date(iso), tz, intlLocale)}`;
  const title = (taskId: string | null) => (taskId ? byId.get(taskId)?.title ?? t("common.unknownItem") : t("common.unknownItem"));

  const accept = async () => {
    if (!state.id) return;
    const id = state.id;
    setState((s) => ({ ...s, status: "applying" }));
    try {
      await applyProposal(id);
      haptics.success();
      sheet.current?.dismiss();
      toast.show({
        message: t("planning.proposal.accepted"),
        tone: "success",
        action: {
          label: t("planning.proposal.undo"),
          onPress: () => {
            void undoProposal(id)
              .then(() => toast.show({ message: t("planning.proposal.undone") }))
              .catch(() => toast.show({ message: t("mobile.api.unavailableTitle"), tone: "error" }));
          },
        },
      });
    } catch (error) {
      setState({ status: "error", error });
    }
  };

  return (
    <Sheet ref={sheet} accessibilityLabel={t("planning.proposal.title")}>
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <CalendarClock size={22} color={colors.primary} />
          <Text variant="title3" style={{ flex: 1 }}>{t("planning.proposal.title")}</Text>
        </View>
        {state.status === "loading" ? (
          <View style={{ paddingVertical: 32, alignItems: "center" }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : state.status === "error" ? (
          <ApiStateNotice error={state.error} onRetry={() => void load(trigger)} />
        ) : total === 0 ? (
          <Text variant="body" tone="muted">{t("mobile.planning.noChanges")}</Text>
        ) : (
          <>
            <Text variant="body" tone="muted">{t("planning.proposal.subtitle")}</Text>
            <Text variant="bodyStrong">{t("planning.proposal.summary", { count: total })}</Text>
            {withContentKeys((p?.explanation ?? []).slice(0, 3), (m) => tm(m, (kind, id) => (kind === "task" ? byId.get(id)?.title : null))).map(({ key, item: m }) => (
              <Text key={key} variant="footnote" tone="muted">• {tm(m, (kind, id) => (kind === "task" ? byId.get(id)?.title : null))}</Text>
            ))}
            {showChanges ? (
              <View style={{ gap: 8 }}>
                {moves.map((m) => (
                  <Text key={`m${m.sessionId}`} variant="footnote">
                    {title(m.taskId)} — {t("planning.proposal.change.moved", { from: when(m.from.start), to: when(m.to.start) })}
                  </Text>
                ))}
                {creates.map((c) => (
                  <Text key={`c${c.id}`} variant="footnote">{title(c.taskId)} — {t("planning.proposal.change.added", { when: when(c.start) })}</Text>
                ))}
                {removals.map((r) => (
                  <Text key={`r${r.id}`} variant="footnote">{title(r.taskId)} — {t("planning.proposal.change.removed", { when: when(r.start) })}</Text>
                ))}
              </View>
            ) : null}
            <Button title={t("planning.proposal.accept")} icon={Check} loading={state.status === "applying"} onPress={() => void accept()} fullWidth haptic="press" />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button title={t("planning.proposal.viewChanges")} variant="secondary" onPress={() => setShowChanges((v) => !v)} style={{ flex: 1 }} />
              <Button
                title={t("planning.proposal.keepCurrent")}
                variant="ghost"
                onPress={() => {
                  sheet.current?.dismiss();
                  toast.show({ message: t("planning.proposal.kept") });
                }}
                style={{ flex: 1 }}
              />
            </View>
          </>
        )}
      </View>
    </Sheet>
  );
});
