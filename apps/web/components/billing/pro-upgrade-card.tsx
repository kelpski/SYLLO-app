"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { Button, Card, cn } from "@syllo/ui";
import { useT } from "@/lib/i18n/client";

/**
 * Calm upgrade card shown where a Pro feature would be. Says what the feature does and that core
 * organisation stays free — no dark patterns, no countdowns.
 */
export function ProUpgradeCard({ feature, className, compact = false, limit = false }: { feature: string; className?: string; compact?: boolean; limit?: boolean }) {
  const t = useT();
  const title = limit ? t("billing.limit.title", { feature: t(`billing.features.${feature}`) }) : t("billing.gate.title", { feature: t(`billing.features.${feature}`) });
  return (
    <Card variant="ai" padding={compact ? "sm" : "md"} className={cn("flex flex-wrap items-center gap-3", className)} data-testid="pro-upgrade">
      <Sparkles aria-hidden className="size-5 shrink-0 text-ai-text" />
      <div className="min-w-48 flex-1">
        <p className="text-body font-medium">{title}</p>
        {!compact ? <p className="text-small text-foreground-secondary">{t(limit ? "billing.limit.body" : "billing.gate.body")}</p> : null}
      </div>
      <Button asChild size="sm" variant="ai">
        <Link href="/settings?section=subscription">{t("billing.gate.cta")}</Link>
      </Button>
    </Card>
  );
}

/** Whether an API error means "this feature needs Pro" (show the card instead of an error). */
export function isProRequired(error: unknown): boolean {
  const e = error as { code?: string; details?: { entitlement?: string } } | null;
  return Boolean(e && e.code === "subscription_required" && e.details?.entitlement);
}

/** Free-plan AI quota reached (subscription_required without a feature entitlement). */
export function isAiLimitReached(error: unknown): boolean {
  const e = error as { code?: string; details?: { entitlement?: string } } | null;
  return Boolean(e && e.code === "subscription_required" && !e.details?.entitlement);
}
