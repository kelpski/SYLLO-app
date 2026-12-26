/**
 * Billing state: server truth from `GET /api/v1/billing/status` (cached per user for offline),
 * RevenueCat user sync on auth changes, an optimistic Pro hint right after a purchase until the
 * webhook lands, and the global calm upgrade sheet for `subscription_required` responses.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api } from "../api";
import { useAuth } from "../auth/AuthProvider";
import { useSyncEngine } from "../offline/OfflineProvider";
import { ignoreFailure } from "../ignoreFailure";
import { gate, mapBillingStatus, type BillingStatus, type FeatureId, type Gate } from "./plans";
import { hasProEntitlement, onCustomerInfo, syncStoreUser } from "./revenuecat";
import { onSubscriptionRequired } from "./upgradeBus";

interface BillingContextValue {
  status: BillingStatus | null;
  loading: boolean;
  error: unknown;
  /** RevenueCat says Pro, server not yet updated. */
  pendingPro: boolean;
  refresh: () => Promise<void>;
  setPendingPro: (v: boolean) => void;
  gateFor: (feature: FeatureId) => Gate;
  /** Upgrade sheet requested by a gated action or a `subscription_required` response. */
  upgradeRequest: { feature: string | null; n: number } | null;
  requestUpgrade: (feature?: string | null) => void;
}

const BillingContext = createContext<BillingContextValue | null>(null);
const CACHE_KEY = "billing_status";

export function BillingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const engine = useSyncEngine();
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [pendingPro, setPendingPro] = useState(false);
  const [upgradeRequest, setUpgradeRequest] = useState<{ feature: string | null; n: number } | null>(null);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const s = mapBillingStatus(await api.get<unknown>("/billing/status"));
      setStatus(s);
      setError(null);
      if (s.plan === "pro") setPendingPro(false);
      if (engine) await ignoreFailure(engine.cache.set(engine.userId, CACHE_KEY, s), "cache billing status");
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [engine]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (engine) {
        const cached = await ignoreFailure(engine.cache.get<BillingStatus>(engine.userId, CACHE_KEY), "read cached billing status");
        if (alive && cached) setStatus(cached.value);
      }
      if (alive) await refresh();
    })();
    return () => {
      alive = false;
    };
  }, [engine, refresh]);

  useEffect(() => {
    void ignoreFailure(syncStoreUser(user?.id ?? null), "link the store account; the server status stays authoritative");
    return onCustomerInfo((info) => {
      if (hasProEntitlement(info)) {
        setPendingPro(true);
        void refresh();
      }
    });
  }, [user?.id, refresh]);

  useEffect(
    () =>
      onSubscriptionRequired((feature) => {
        seq.current += 1;
        setUpgradeRequest({ feature, n: seq.current });
      }),
    [],
  );

  const value = useMemo<BillingContextValue>(
    () => ({
      status,
      loading,
      error,
      pendingPro,
      refresh,
      setPendingPro,
      gateFor: (feature) => gate(feature, status, pendingPro),
      upgradeRequest,
      requestUpgrade: (feature = null) => {
        seq.current += 1;
        setUpgradeRequest({ feature, n: seq.current });
      },
    }),
    [status, loading, error, pendingPro, refresh, upgradeRequest],
  );
  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}

export function useBilling(): BillingContextValue {
  const ctx = useContext(BillingContext);
  if (!ctx) throw new Error("useBilling must be used inside <BillingProvider>.");
  return ctx;
}
