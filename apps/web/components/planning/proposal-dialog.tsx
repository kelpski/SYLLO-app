"use client";

import { AlertTriangle, ArrowRight, CalendarClock, Check, Minus, Plus, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Spinner, useToast } from "@syllo/ui";
import { apiErrorInfo } from "@/lib/api/client";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useEngineText, useProposalActions, type ProposalResponse } from "@/lib/planning/api";
import { withContentKeys } from "@syllo/utils";

type ChangeRow =
  | { id: string; kind: "moved"; taskId: string | null; from: { start: string; end: string }; to: { start: string; end: string } }
  | { id: string; kind: "added" | "removed"; taskId: string | null; start: string; end: string };

/**
 * Review a schedule proposal before anything changes: Accept, View changes (diff), Modify
 * (choose which changes), Keep current plan. After accepting, the toast offers Undo.
 */
export function ProposalDialog({ open, onOpenChange, data }: { open: boolean; onOpenChange: (open: boolean) => void; data: ProposalResponse | null }) {
  const t = useT();
  const f = useFormat();
  const { text, taskName } = useEngineText();
  const { apply, undo } = useProposalActions();
  const { toast } = useToast();
  const [mode, setMode] = useState<"summary" | "changes" | "modify">("summary");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  const rows: ChangeRow[] = useMemo(() => {
    if (!data) return [];
    const p = data.proposal;
    return [
      ...p.moves.map((m) => ({ id: m.sessionId, kind: "moved" as const, taskId: m.taskId, from: m.from, to: m.to })),
      ...p.creates.map((c) => ({ id: c.sessionId, kind: "added" as const, taskId: c.taskId, start: c.start, end: c.end })),
      ...p.removals.map((c) => ({ id: c.sessionId, kind: "removed" as const, taskId: c.taskId, start: c.start, end: c.end })),
    ];
  }, [data]);

  const when = (start: string, end: string) => `${f.date(start, "short")} ${f.time(start)}–${f.time(end)}`;
  const close = () => {
    setMode("summary");
    setExcluded(new Set());
    onOpenChange(false);
  };

  const accept = async () => {
    if (!data) return;
    const selection = mode === "modify" ? rows.filter((r) => !excluded.has(r.id)).map((r) => r.id) : undefined;
    try {
      const res = await apply.mutateAsync({ id: data.proposalId, ...(selection ? { selection } : {}) });
      close();
      toast({
        title: t("planning.proposal.accepted"),
        description: [
          res.applied.moved ? t("planning.proposal.counts.moved", { count: res.applied.moved }) : null,
          res.applied.created ? t("planning.proposal.counts.added", { count: res.applied.created }) : null,
          res.applied.removed ? t("planning.proposal.counts.removed", { count: res.applied.removed }) : null,
          res.applied.skipped.length ? t("planWeb.skippedFixed", { count: res.applied.skipped.length }) : null,
        ]
          .filter(Boolean)
          .join(" · "),
        variant: "success",
        undo: {
          label: t("planning.proposal.undo"),
          onUndo: () => void undo.mutateAsync(data.proposalId).then(() => toast({ title: t("planning.proposal.undone") })),
        },
      });
    } catch (e) {
      toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
    }
  };

  const p = data?.proposal;
  const unschedulable = p?.unschedulable ?? [];
  const atRisk = p?.impact.deadlinesAtRisk ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent size="lg" closeLabel={t("common.close")}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles aria-hidden className="size-5 text-ai-text" />
            {t("planning.proposal.title")}
          </DialogTitle>
          <DialogDescription>{t("planning.proposal.subtitle")}</DialogDescription>
        </DialogHeader>

        {!p ? (
          <div className="grid place-items-center py-10">
            <Spinner />
          </div>
        ) : p.isEmpty && !unschedulable.length ? (
          <EmptyState size="sm" icon={<Check />} title={t("planWeb.noChanges")} description={t("planWeb.noChangesHint")} />
        ) : (
          <div className="space-y-4" data-testid="proposal">
            <p className="text-body-lg font-semibold">{t("planning.proposal.summary", { count: rows.length })}</p>
            <div className="flex flex-wrap gap-2">
              {p.moves.length ? <Badge variant="primary">{t("planning.proposal.counts.moved", { count: p.moves.length })}</Badge> : null}
              {p.creates.length ? <Badge variant="success">{t("planning.proposal.counts.added", { count: p.creates.length })}</Badge> : null}
              {p.removals.length ? <Badge variant="warning">{t("planning.proposal.counts.removed", { count: p.removals.length })}</Badge> : null}
            </div>

            {p.explanation.length ? (
              <ul className="space-y-1 rounded-[12px] bg-ai-soft/60 px-4 py-3 text-small">
                {withContentKeys(p.explanation.slice(0, 5), text).map(({ key, item: m }) => (
                  <li key={key} className="flex gap-2">
                    <Sparkles aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ai-text" />
                    {text(m)}
                  </li>
                ))}
              </ul>
            ) : null}

            {unschedulable.length || atRisk.length ? (
              <div role="status" className="space-y-1 rounded-[12px] border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-text">
                <p className="flex items-center gap-2 font-semibold">
                  <AlertTriangle aria-hidden className="size-4" /> {t("planWeb.insufficientTime")}
                </p>
                {unschedulable.map((u) => (
                  <p key={u.taskId}>
                    {t("planWeb.shortfall", { title: taskName(u.taskId) ?? t("common.unknownItem"), minutes: u.shortfallMinutes })} {text(u.reason)}
                  </p>
                ))}
                {atRisk
                  .filter((r) => !unschedulable.some((u) => u.taskId === r.taskId))
                  .map((r) => (
                    <p key={r.taskId}>{t("planWeb.shortfall", { title: taskName(r.taskId) ?? t("common.unknownItem"), minutes: r.shortfallMinutes })}</p>
                  ))}
                <p className="text-caption">{t("planWeb.insufficientHint")}</p>
              </div>
            ) : null}

            {mode !== "summary" && rows.length ? (
              <ul className="max-h-80 space-y-2 overflow-y-auto pr-1" aria-label={t("planning.proposal.viewChanges")}>
                {rows.map((r) => {
                  const title = taskName(r.taskId) ?? t("planWeb.studySession");
                  const Icon = r.kind === "moved" ? CalendarClock : r.kind === "added" ? Plus : Minus;
                  return (
                    <li key={r.id} className="flex items-start gap-3 rounded-[12px] border border-border bg-card px-3 py-2.5">
                      {mode === "modify" ? (
                        <Checkbox
                          className="mt-0.5"
                          checked={!excluded.has(r.id)}
                          aria-label={title}
                          onCheckedChange={(c) =>
                            setExcluded((prev) => {
                              const next = new Set(prev);
                              if (c === true) next.delete(r.id);
                              else next.add(r.id);
                              return next;
                            })
                          }
                        />
                      ) : (
                        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-foreground-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body font-medium">{title}</p>
                        <p className="flex flex-wrap items-center gap-1 text-small text-foreground-secondary">
                          {r.kind === "moved" ? (
                            <>
                              <span className="line-through decoration-foreground-muted">{when(r.from.start, r.from.end)}</span>
                              <ArrowRight aria-hidden className="size-3.5" />
                              <span className="font-medium text-foreground">{when(r.to.start, r.to.end)}</span>
                            </>
                          ) : r.kind === "added" ? (
                            t("planning.proposal.change.added", { when: when(r.start, r.end) })
                          ) : (
                            t("planning.proposal.change.removed", { when: when(r.start, r.end) })
                          )}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <p className="text-caption text-foreground-muted">{t("planWeb.fixedNote")}</p>
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-2">
            {rows.length && mode !== "changes" ? (
              <Button variant="ghost" onClick={() => setMode("changes")}>
                {t("planning.proposal.viewChanges")}
              </Button>
            ) : null}
            {rows.length > 1 && mode !== "modify" ? (
              <Button variant="ghost" onClick={() => setMode("modify")}>
                {t("planning.proposal.modify")}
              </Button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                close();
                if (rows.length) toast({ title: t("planning.proposal.kept") });
              }}
            >
              {t("planning.proposal.keepCurrent")}
            </Button>
            {rows.length ? (
              <Button variant="ai" onClick={() => void accept()} loading={apply.isPending} disabled={mode === "modify" && excluded.size === rows.length}>
                {t("planning.proposal.accept")}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Button that builds a proposal (or a recovery plan) and opens the review dialog. */
export function GeneratePlanButton({ trigger = "manual", recovery = false, label, variant = "ai", size = "md", icon }: { trigger?: string; recovery?: boolean; label: string; variant?: "ai" | "outline" | "secondary" | "ghost"; size?: "sm" | "md"; icon?: React.ReactNode }) {
  const t = useT();
  const { create } = useProposalActions();
  const { toast } = useToast();
  const [data, setData] = useState<ProposalResponse | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        size={size}
        leadingIcon={icon ?? <Sparkles />}
        loading={create.isPending}
        onClick={async () => {
          try {
            setData(null);
            setOpen(true);
            setData(await create.mutateAsync({ trigger, recovery }));
          } catch (e) {
            setOpen(false);
            toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
          }
        }}
      >
        {label}
      </Button>
      <ProposalDialog open={open} onOpenChange={setOpen} data={data} />
    </>
  );
}
