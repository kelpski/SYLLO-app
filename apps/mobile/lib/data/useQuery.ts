/**
 * Offline-first query hook: returns the last cached snapshot instantly (SQLite, per user), then
 * refreshes from Supabase / the API when online. Refetches on invalidation, reconnect and app
 * foreground (when older than `staleMs`). Never fabricates data: when nothing is cached and the
 * fetch fails, `error` is set and `data` stays `undefined`.
 */
import NetInfo from "@react-native-community/netinfo";
import type { SylloClient } from "@syllo/database";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { ignoreFailure } from "../ignoreFailure";
import { useSyncEngine } from "../offline/OfflineProvider";
import { getSupabase } from "../supabase";
import { matchesPrefix, onCacheWrite, onInvalidate } from "./queryBus";

export interface QueryState<T> {
  data: T | undefined;
  /** First load with nothing cached. */
  loading: boolean;
  /** Background refresh in progress. */
  refreshing: boolean;
  error: unknown;
  /** When the shown data was fetched from the server (epoch ms). */
  updatedAt: number | null;
  /** Shown data came from the device cache and has not been refreshed yet this session. */
  fromCache: boolean;
  refresh: () => Promise<void>;
}

export interface QueryOptions {
  enabled?: boolean;
  staleMs?: number;
  /** Do not persist to the device cache (e.g. very large or sensitive results). */
  noCache?: boolean;
}

export function useQuery<T>(
  key: string | null,
  fetcher: (db: SylloClient) => Promise<T>,
  options: QueryOptions = {},
): QueryState<T> {
  const engine = useSyncEngine();
  const enabled = (options.enabled ?? true) && key !== null && engine !== null;
  const staleMs = options.staleMs ?? 60_000;
  const [state, setState] = useState<Omit<QueryState<T>, "refresh">>({
    data: undefined,
    loading: enabled,
    refreshing: false,
    error: null,
    updatedAt: null,
    fromCache: false,
  });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const updatedRef = useRef<number | null>(null);

  const run = useCallback(async () => {
    if (!enabled || !key || !engine) return;
    const db = getSupabase();
    if (!db) return;
    setState((s) => ({ ...s, refreshing: true }));
    try {
      const data = await fetcherRef.current(db);
      const now = Date.now();
      updatedRef.current = now;
      if (!options.noCache) await ignoreFailure(engine.cache.set(engine.userId, key, data, now), "write the offline cache");
      setState({ data, loading: false, refreshing: false, error: null, updatedAt: now, fromCache: false });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, refreshing: false, error }));
    }
  }, [enabled, key, engine, options.noCache]);

  // Cache first, then network.
  useEffect(() => {
    if (!enabled || !key || !engine) return;
    let alive = true;
    void (async () => {
      const cached = options.noCache ? null : await ignoreFailure(engine.cache.get<T>(engine.userId, key), "read the offline cache");
      if (!alive) return;
      if (cached) {
        updatedRef.current = cached.updatedAt;
        setState({ data: cached.value, loading: false, refreshing: false, error: null, updatedAt: cached.updatedAt, fromCache: true });
      }
      const net = await NetInfo.fetch();
      if (!alive) return;
      if (net.isConnected === false) {
        setState((s) => ({ ...s, loading: false }));
        return;
      }
      await run();
    })();
    return () => {
      alive = false;
    };
  }, [enabled, key, engine, run, options.noCache]);

  useEffect(() => {
    if (!enabled || !key) return;
    const offBus = onInvalidate((prefix) => {
      if (matchesPrefix(key, prefix)) void run();
    });
    const offCache = onCacheWrite((written) => {
      if (written !== key || !engine) return;
      void engine.cache.get<T>(engine.userId, key).then((c) => {
        if (c) setState((s) => ({ ...s, data: c.value }));
      });
    });
    const offNet = NetInfo.addEventListener((s) => {
      if (s.isConnected && s.isInternetReachable !== false && (updatedRef.current ?? 0) < Date.now() - 5_000) void run();
    });
    const appSub = AppState.addEventListener("change", (s) => {
      if (s === "active" && (updatedRef.current ?? 0) < Date.now() - staleMs) void run();
    });
    return () => {
      offBus();
      offCache();
      offNet();
      appSub.remove();
    };
  }, [enabled, key, run, staleMs, engine]);

  return { ...state, refresh: run };
}
