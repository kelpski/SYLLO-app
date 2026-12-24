"use client";

import { AlertTriangle, Gauge } from "lucide-react";
import { Badge, EmptyState, ErrorState, Skeleton, Tooltip, cn } from "@syllo/ui";
import { apiErrorInfo } from "@/lib/api/client";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useEngineText, useWorkload, type WorkloadDay } from "@/lib/planning/api";
import { GeneratePlanButton } from "./proposal-dialog";

const PRESSURE_BAR: Record<WorkloadDay["pressure"], string> = {
  low: "bg-success",
  normal: "bg-primary",
  high: "bg-warning",
  overloaded: "bg-urgent",
};
const PRESSURE_KEY: Record<WorkloadDay["pressure"], string> = {
  low: "planning.workload.light",
  normal: "planning.workload.balanced",
  high: "planning.workload.busy",
  overloaded: "planning.workload.overloaded",
};

/** Compact bar chart: planned study minutes per day against the daily limit. */
export function WorkloadChart({ from, to, compact = false }: { from: string; to: string; compact?: boolean }) {
  const t = useT();
  const f = useFormat();
  const q = useWorkload(from, to);
  const { text } = useEngineText();
  if (q.isPending) return <Skeleton className={compact ? "h-16" : "h-40"} />;
  if (q.isError) return <p className="px-1 text-caption text-foreground-muted">{t(apiErrorInfo(q.error).messageKey)}</p>;
  const days = q.data.days;
  const max = Math.max(60, ...days.map((d) => Math.max(d.plannedMinutes, d.capMinutes)));
  return (
    <figure aria-label={t("planning.workload.forecast")} data-testid="workload-chart">
      <div className={cn("flex items-end gap-1.5", compact ? "h-14" : "h-40")}>
        {days.map((d) => {
          const pct = Math.round((d.plannedMinutes / max) * 100);
          const cap = Math.round((d.capMinutes / max) * 100);
          return (
            <Tooltip key={d.date} content={`${f.dateOnly(d.date, "weekdayDayMonth")}: ${f.duration(d.plannedMinutes)} / ${f.duration(d.capMinutes)}${d.message ? ` — ${text(d.message)}` : ""}`}>
              <div className="relative flex h-full flex-1 flex-col justify-end" tabIndex={0} role="img" aria-label={`${f.dateOnly(d.date, "short")}: ${f.duration(d.plannedMinutes)}, ${t(PRESSURE_KEY[d.pressure])}`}>
                <div className="absolute inset-x-0 border-t border-dashed border-border-strong" style={{ bottom: `${cap}%` }} aria-hidden />
                <div className={cn("w-full rounded-t-[4px] transition-[height]", PRESSURE_BAR[d.pressure], d.plannedMinutes === 0 && "bg-border")} style={{ height: `${Math.max(3, pct)}%` }} />
              </div>
            </Tooltip>
          );
        })}
      </div>
      {!compact ? (
        <div className="mt-1 flex gap-1.5">
          {days.map((d) => (
            <span key={d.date} className="flex-1 text-center text-caption text-foreground-muted">
              {f.dateOnly(d.date, "short").replace(/\.$/, "")}
            </span>
          ))}
        </div>
      ) : null}
    </figure>
  );
}

/** Calendar "Workload overview" view: chart, busy days and redistribution suggestions. */
export function WorkloadOverview({ from, to }: { from: string; to: string }) {
  const t = useT();
  const f = useFormat();
  const q = useWorkload(from, to);
  const { text } = useEngineText();
  if (q.isPending) return <Skeleton className="m-4 h-72" />;
  if (q.isError) return <ErrorState title={t("errors.server.title")} description={t(apiErrorInfo(q.error).messageKey)} onRetry={() => q.refetch()} retryLabel={t("common.actions.retry")} />;
  const days = q.data.days;
  const busy = days.filter((d) => d.pressure === "high" || d.pressure === "overloaded");
  return (
    <div className="space-y-6 overflow-y-auto p-5" data-testid="workload-overview">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-h3">
            <Gauge aria-hidden className="size-5 text-foreground-muted" />
            {t("planning.workload.title")}
          </h2>
          <p className="text-small text-foreground-secondary">{t("planWeb.workloadTotal", { duration: f.duration(q.data.totalPlannedMinutes) })}</p>
        </div>
        {busy.length ? <GeneratePlanButton label={t("planWeb.rebalance")} size="sm" /> : null}
      </div>
      <WorkloadChart from={from} to={to} />
      <div className="flex flex-wrap gap-3 text-caption text-foreground-muted">
        {(Object.keys(PRESSURE_BAR) as WorkloadDay["pressure"][]).map((p) => (
          <span key={p} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-full", PRESSURE_BAR[p])} aria-hidden />
            {t(PRESSURE_KEY[p])}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t border-dashed border-border-strong" aria-hidden /> {t("planWeb.dailyLimit")}
        </span>
      </div>
      {busy.length === 0 ? (
        <EmptyState size="sm" icon={<Gauge />} title={t("planWeb.workloadBalanced")} description={t("planWeb.workloadBalancedHint")} />
      ) : (
        <ul className="space-y-2">
          {busy.map((d) => (
            <li key={d.date} className="flex items-start gap-3 rounded-[12px] border border-border px-4 py-3">
              <AlertTriangle aria-hidden className={cn("mt-0.5 size-4", d.pressure === "overloaded" ? "text-urgent-text" : "text-warning-text")} />
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium">{f.dateOnly(d.date, "weekdayDayMonth")}</p>
                <p className="text-small text-foreground-secondary">{d.message ? text(d.message) : `${f.duration(d.plannedMinutes)} / ${f.duration(d.capMinutes)}`}</p>
              </div>
              <Badge variant={d.pressure === "overloaded" ? "urgent" : "warning"}>{t(PRESSURE_KEY[d.pressure])}</Badge>
            </li>
          ))}
        </ul>
      )}
      {q.data.suggestions.length ? (
        <section className="space-y-2">
          <h3 className="text-label">{t("planWeb.suggestions")}</h3>
          <ul className="space-y-1 text-small text-foreground-secondary">
            {q.data.suggestions.slice(0, 6).map((s, i) => (
              <li key={`${s.sessionId}-${i}`}>• {text(s.message)}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
