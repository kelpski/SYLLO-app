"use client";

import { Backpack, Clock, LifeBuoy, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Input, Skeleton, cn } from "@syllo/ui";
import { apiErrorInfo } from "@/lib/api/client";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useBackpack, useEngineText, useFreeTime, useTodayPlan } from "@/lib/planning/api";
import { GeneratePlanButton } from "./proposal-dialog";

/** Predicted finish time line for the overview ring card (only when the engine computed one). */
export function PredictedFinish() {
  const today = useTodayPlan();
  const { text } = useEngineText();
  if (!today.data?.prediction?.message) return null;
  return (
    <p className="flex items-center gap-1.5 text-small text-foreground-secondary" data-testid="predicted-finish">
      <Clock aria-hidden className="size-3.5 shrink-0" />
      {text(today.data.prediction.message)}
    </p>
  );
}

/** Planning engine recommendation (what to do next and why). */
export function RecommendationCard() {
  const t = useT();
  const f = useFormat();
  const today = useTodayPlan();
  const { text, taskName } = useEngineText();
  const rec = today.data?.recommendation;
  const next = today.data?.summary.nextAction;
  if (today.isPending) return <Skeleton className="h-24" />;
  if (today.isError) return null;
  return (
    <Card variant="ai" padding="md" className="space-y-2" data-testid="recommendation">
      <p className="flex items-center gap-1.5 text-label text-ai-text">
        <Sparkles aria-hidden className="size-4" /> {t("planWeb.recommended")}
      </p>
      {rec ? (
        <>
          <p className="text-body font-semibold">
            {taskName(rec.taskId) ?? t("common.unknownItem")} · {f.duration(rec.minutes)}
          </p>
          <p className="text-small text-foreground-secondary">{text(rec.message)}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild size="sm" variant="secondary">
              <Link href={`/assignments?task=${rec.taskId}`}>{t("planWeb.openTask")}</Link>
            </Button>
            <Button asChild size="sm" variant="ghost" leadingIcon={<Timer />}>
              <Link href={`/focus?taskId=${rec.taskId}`}>{t("dashboard.quickActions.startFocus")}</Link>
            </Button>
          </div>
        </>
      ) : (
        <p className="text-small text-foreground-secondary">{text(next?.message)}</p>
      )}
    </Card>
  );
}

const QUICK = [10, 20, 30, 60] as const;

/** "I have N minutes" quick availability → best things to do now (planning engine). */
export function FreeTimeCard() {
  const t = useT();
  const f = useFormat();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [custom, setCustom] = useState("");
  const free = useFreeTime(minutes);
  const { text, taskName } = useEngineText();
  return (
    <Card data-testid="free-time">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock aria-hidden className="size-4 text-foreground-muted" />
          {t("planWeb.freeTimeTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("planWeb.freeTimeTitle")}>
          {QUICK.map((m) => (
            <Button key={m} size="sm" variant={minutes === m ? "primary" : "secondary"} onClick={() => setMinutes(m)} aria-pressed={minutes === m}>
              {f.duration(m)}
            </Button>
          ))}
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(custom);
              if (Number.isFinite(n) && n >= 5 && n <= 480) setMinutes(Math.round(n));
            }}
          >
            <Input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 3))} inputMode="numeric" placeholder={t("planWeb.customMinutes")} aria-label={t("planWeb.customMinutes")} className="h-8 w-20" />
            <Button size="sm" variant="ghost" type="submit" disabled={!custom}>
              {t("common.continue")}
            </Button>
          </form>
        </div>
        {minutes === null ? (
          <p className="text-small text-foreground-muted">{t("planWeb.freeTimeHint")}</p>
        ) : free.isPending ? (
          <Skeleton className="h-16" />
        ) : free.isError ? (
          <p className="text-small text-urgent-text">{t(apiErrorInfo(free.error).messageKey)}</p>
        ) : free.data!.recommendations.length === 0 ? (
          <p className="text-small text-foreground-secondary">{t("planWeb.freeTimeNothing")}</p>
        ) : (
          <ul className="space-y-2">
            {free.data!.recommendations.map((r) => (
              <li key={r.taskId}>
                <Link href={`/assignments?task=${r.taskId}`} className="block rounded-[12px] border border-border px-3 py-2 hover:bg-hover">
                  <p className="text-body font-medium">{taskName(r.taskId) ?? t("common.unknownItem")}</p>
                  <p className="text-small text-foreground-secondary">{text(r.reason)}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Tomorrow's backpack checklist (ticks are kept on this device for that date). */
export function BackpackCard() {
  const t = useT();
  const f = useFormat();
  const pack = useBackpack(null);
  const { text } = useEngineText();
  const storageKey = pack.data ? `syllo-backpack-${pack.data.date}` : null;
  const [packed, setPacked] = useState<Record<string, boolean>>({});
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  if (storageKey && loadedFor !== storageKey && typeof window !== "undefined") {
    setLoadedFor(storageKey);
    try {
      setPacked(JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as Record<string, boolean>);
    } catch {
      setPacked({});
    }
  }
  const items = pack.data?.items ?? [];
  const itemKey = (i: (typeof items)[number]) => `${i.item.key}|${JSON.stringify(i.item.params ?? {})}|${i.label ?? ""}`;
  const allPacked = items.length > 0 && items.every((i) => packed[itemKey(i)]);
  return (
    <Card data-testid="backpack">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Backpack aria-hidden className="size-4 text-foreground-muted" />
          {t("backpack.title")}
        </CardTitle>
        {pack.data ? <p className="text-caption text-foreground-muted">{f.dateOnly(pack.data.date, "weekdayDayMonth")}</p> : null}
      </CardHeader>
      <CardContent>
        {pack.isPending ? (
          <Skeleton className="h-16" />
        ) : pack.isError ? (
          <p className="text-small text-foreground-muted">{t(apiErrorInfo(pack.error).messageKey)}</p>
        ) : items.length === 0 ? (
          <p className="text-small text-foreground-muted">{t("backpack.empty")}</p>
        ) : (
          <ul className="space-y-1.5">
            {items.map((i) => {
              const key = itemKey(i);
              const label = i.label ? t("backpack.item.custom", { label: i.label }) : text(i.item);
              return (
                <li key={key} className="flex items-start gap-2.5">
                  <Checkbox
                    className="mt-0.5"
                    checked={packed[key] === true}
                    aria-label={label}
                    onCheckedChange={(c) => {
                      const next = { ...packed, [key]: c === true };
                      setPacked(next);
                      if (storageKey) window.localStorage.setItem(storageKey, JSON.stringify(next));
                    }}
                  />
                  <div className="min-w-0">
                    <p className={cn("text-body", packed[key] && "text-foreground-muted line-through")}>{label}</p>
                    {i.reasons[0] ? <p className="text-caption text-foreground-muted">{text(i.reasons[0])}</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {allPacked ? <p className="mt-2 text-small text-success-text">{t("backpack.allPacked")}</p> : null}
      </CardContent>
    </Card>
  );
}

/** Plan generation + "I'm behind" recovery mode. */
export function PlanActionsCard() {
  const t = useT();
  return (
    <Card padding="md" className="space-y-3">
      <div>
        <p className="text-h4">{t("planning.title")}</p>
        <p className="text-small text-foreground-secondary">{t("planWeb.planHint")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <GeneratePlanButton label={t("planWeb.generatePlan")} size="sm" />
        <GeneratePlanButton recovery label={t("planWeb.imBehind")} variant="outline" size="sm" icon={<LifeBuoy />} />
      </div>
    </Card>
  );
}
