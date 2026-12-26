"use client";

import type { Entitlement } from "@syllo/api/plans";
import { api } from "@/lib/api/client";
import { useQuery } from "@/lib/data/queries";

export interface UsageMeter {
  used: number;
  limit: number;
  remaining: number;
  period: "day" | "week" | "month";
}

export interface BillingStatus {
  plan: "free" | "pro";
  status: "active" | "trialing" | "past_due" | "in_grace_period" | "canceled" | "expired" | "none";
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  inGracePeriod: boolean;
  graceEndsAt: string | null;
  provider: "stripe" | "revenuecat" | "manual" | null;
  billingInterval: "month" | "year" | null;
  overlapping: boolean;
  entitlements: Entitlement[];
  usage: { chat: UsageMeter; imports: UsageMeter; generations: UsageMeter };
}

export const billingKey = ["billing-status"] as const;

/** Server-computed plan, subscription state and usage (`/api/v1/billing/status`). */
export function useBillingStatus() {
  return useQuery({ queryKey: billingKey, queryFn: () => api.get<BillingStatus>("/api/v1/billing/status"), staleTime: 60_000 });
}

/** True/false once known; undefined while loading. UI hint only — the server enforces. */
export function useHasEntitlement(key: Entitlement): boolean | undefined {
  const q = useBillingStatus();
  return q.data ? q.data.entitlements.includes(key) : undefined;
}

/**
 * Study help (flashcards, practice tests, revision plans): Premium, or Free with tries left in
 * its weekly allowance. The server enforces the same rule; this only decides what to show.
 */
export function useCanUseStudyHelp(key: Entitlement): boolean | undefined {
  const q = useBillingStatus();
  if (!q.data) return undefined;
  return q.data.entitlements.includes(key) || q.data.usage.generations.remaining > 0;
}
