"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, Smartphone } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { PLAN_FEATURES, type PlanPrices } from "@syllo/api/plans";
import { Badge, Button, Card, ProgressBar, SegmentedControl, Skeleton, cn, useToast } from "@syllo/ui";
import { api, apiErrorInfo } from "@/lib/api/client";
import { billingKey, useBillingStatus, type BillingStatus, type UsageMeter } from "@/lib/billing/status";
import { useFormat } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n/client";

function formatEur(amount: number, locale: string) {
  return new Intl.NumberFormat(locale === "lv" ? "lv-LV" : "en-IE", { style: "currency", currency: "EUR" }).format(amount);
}

/** Settings → Subscription: plan, renewal, usage meters, upgrade, manage, honest states. */
export function SubscriptionSection({ checkoutConfigured, portalConfigured, prices }: { checkoutConfigured: boolean; portalConfigured: boolean; prices: PlanPrices }) {
  const t = useT();
  const f = useFormat();
  const locale = useLocale();
  const qc = useQueryClient();
  const params = useSearchParams();
  const { toast } = useToast();
  const status = useBillingStatus();
  const [period, setPeriod] = useState<"monthly" | "yearly">("yearly");
  const [busy, setBusy] = useState<"checkout" | "portal" | null>(null);

  const checkout = params.get("checkout");
  useEffect(() => {
    if (!checkout) return;
    toast({ title: t(checkout === "success" ? "billing.checkout.success" : "billing.checkout.cancelled"), variant: checkout === "success" ? "success" : "default" });
    // The webhook may land a moment after the redirect: refresh a few times.
    const ids = [1500, 5000, 12000].map((ms) => setTimeout(() => void qc.invalidateQueries({ queryKey: billingKey }), ms));
    return () => ids.forEach(clearTimeout);
  }, [checkout, qc, t, toast]);

  const go = async (kind: "checkout" | "portal") => {
    setBusy(kind);
    try {
      const res = kind === "checkout" ? await api.post<{ url: string }>("/api/v1/billing/checkout", { period }) : await api.post<{ url: string }>("/api/v1/billing/portal");
      window.location.assign(res.url);
    } catch (e) {
      const info = apiErrorInfo(e);
      const key = info.details?.messageKey as string | undefined;
      toast({ title: key && t(key) !== key ? t(key) : t(info.messageKey), variant: "error" });
      setBusy(null);
    }
  };

  if (status.isPending) return <Skeleton className="h-72" />;
  if (status.isError) {
    return (
      <Card padding="lg" className="text-small text-foreground-secondary">
        {t(apiErrorInfo(status.error).messageKey)}
      </Card>
    );
  }
  const s = status.data;
  const pro = s.plan === "pro";

  return (
    <div className="space-y-6" data-testid="subscription">
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-caption text-foreground-muted">{t("subscription.current")}</p>
            <p className="text-h3">{pro ? t("subscription.plans.pro.name") : t("subscription.plans.free.name")}</p>
            <p className="text-small text-foreground-secondary">{pro ? t("subscription.plans.pro.description") : t("subscription.plans.free.description")}</p>
          </div>
          <StatusBadge s={s} />
        </div>
        <StateNotice s={s} />
        {pro && s.provider ? (
          <p className="flex items-center gap-2 text-small text-foreground-secondary">
            {s.provider === "stripe" ? <CreditCard aria-hidden className="size-4" /> : <Smartphone aria-hidden className="size-4" />}
            {s.provider === "stripe" ? t("subscription.billedBy.stripe") : t("billing.billedByStore")}
            {s.billingInterval ? ` · ${t(`billing.interval.${s.billingInterval}`)}` : ""}
            {s.periodEnd ? ` · ${t(s.cancelAtPeriodEnd || s.status === "canceled" ? "subscription.endsOn" : "subscription.renews", { date: f.date(s.periodEnd, "long") })}` : ""}
          </p>
        ) : null}
        {s.overlapping ? <p className="rounded-[12px] bg-warning-soft px-3 py-2 text-small text-warning-text">{t("billing.overlap")}</p> : null}
        <div className="flex flex-wrap gap-2">
          {pro && s.provider === "stripe" ? (
            <Button variant="outline" loading={busy === "portal"} disabled={!portalConfigured} onClick={() => void go("portal")}>
              {t("subscription.manage")}
            </Button>
          ) : null}
        </div>
        {pro && s.provider === "revenuecat" ? <p className="text-caption text-foreground-muted">{t("billing.manageInStore")}</p> : null}
      </Card>

      <Card padding="lg" className="space-y-4">
        <p className="text-label">{t("billing.usageTitle")}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Meter label={t("billing.usage.chat")} m={s.usage.chat} />
          <Meter label={t("billing.usage.imports")} m={s.usage.imports} />
          <Meter label={t("billing.usage.generations")} m={s.usage.generations} />
        </div>
      </Card>

      {!pro ? (
        <Card variant="ai" padding="lg" className="space-y-4" data-testid="upgrade">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-h4">{t("subscription.upgrade")}</p>
            <SegmentedControl<"monthly" | "yearly">
              aria-label={t("billing.period")}
              size="sm"
              value={period}
              onValueChange={setPeriod}
              options={[
                { value: "monthly", label: t("billing.monthly") },
                { value: "yearly", label: `${t("billing.yearly")} · ${t("subscription.plans.pro.yearlySavings", { percent: `${prices.yearlySavingPercent}%` })}` },
              ]}
            />
          </div>
          <p className="text-h2">
            {period === "monthly" ? t("subscription.plans.pro.monthly", { price: formatEur(prices.monthly, locale) }) : t("subscription.plans.pro.yearly", { price: formatEur(prices.yearly, locale) })}
          </p>
          {period === "yearly" ? <p className="text-small text-foreground-secondary">{t("billing.yearlyPerMonth", { price: formatEur(prices.yearlyPerMonth, locale) })}</p> : null}
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {PLAN_FEATURES.filter((x) => x.pro !== x.free).map((x) => (
              <li key={x.id} className="flex items-start gap-2 text-small">
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ai-text" /> {t(`billing.features.${x.id}`)}
                {x.free ? <span className="text-foreground-muted">({t(`billing.level.${x.pro}`)})</span> : null}
              </li>
            ))}
          </ul>
          {checkoutConfigured ? (
            <Button variant="ai" size="lg" loading={busy === "checkout"} onClick={() => void go("checkout")}>
              {t("billing.continueToPayment")}
            </Button>
          ) : (
            <p role="status" className="rounded-[12px] bg-background-secondary px-3 py-2 text-small text-foreground-secondary">
              {t("billing.states.notConfigured")}
            </p>
          )}
          <p className="text-caption text-foreground-muted">{t("billing.freeStaysFree")}</p>
        </Card>
      ) : null}

      <p className="text-caption text-foreground-muted">{t("billing.restoreNote")}</p>
    </div>
  );
}

function StatusBadge({ s }: { s: BillingStatus }) {
  const t = useT();
  if (s.status === "none" || s.plan === "free") return <Badge>{t("subscription.plans.free.price")}</Badge>;
  if (s.inGracePeriod) return <Badge variant="warning">{t("subscription.status.in_grace_period")}</Badge>;
  if (s.cancelAtPeriodEnd || s.status === "canceled") return <Badge variant="warning">{t("subscription.status.canceled")}</Badge>;
  return <Badge variant={s.status === "active" || s.status === "trialing" ? "success" : "warning"}>{t(`subscription.status.${s.status}`)}</Badge>;
}

function StateNotice({ s }: { s: BillingStatus }) {
  const t = useT();
  const f = useFormat();
  if (s.inGracePeriod && s.graceEndsAt) return <p className="rounded-[12px] bg-warning-soft px-3 py-2 text-small text-warning-text">{t("billing.graceNotice", { date: f.date(s.graceEndsAt, "long") })}</p>;
  if (s.plan === "pro" && (s.cancelAtPeriodEnd || s.status === "canceled") && s.periodEnd) return <p className="rounded-[12px] bg-background-secondary px-3 py-2 text-small">{t("billing.canceledUntil", { date: f.date(s.periodEnd, "long") })}</p>;
  if (s.plan === "free" && (s.status === "past_due" || s.status === "expired" || s.status === "canceled")) return <p className="rounded-[12px] bg-background-secondary px-3 py-2 text-small">{t(`billing.ended.${s.status}`)}</p>;
  return null;
}

function Meter({ label, m }: { label: string; m: UsageMeter }) {
  const t = useT();
  return (
    <div className="space-y-1.5">
      <p className="flex justify-between text-small">
        <span>{label}</span>
        <span className={cn("tabular-nums", m.remaining === 0 && "text-urgent-text")}>{m.used}/{m.limit}</span>
      </p>
      <ProgressBar value={Math.min(m.used, m.limit)} max={Math.max(1, m.limit)} label={label} tone={m.remaining === 0 ? "urgent" : "primary"} />
      <p className="text-caption text-foreground-muted">{t(m.period === "day" ? "billing.resetsDaily" : m.period === "week" ? "billing.resetsWeekly" : "billing.resetsMonthly")}</p>
    </div>
  );
}
