import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";

import { SqliteCacheStore, SqliteQueueStore } from "./sqliteStore";
import { SyncEngine } from "./syncEngine";
import type { SyncStatus } from "./syncStatus";
import { isOnline } from "../api";
import { getSupabase } from "../supabase";
import { createRepoTransport } from "./repoTransport";
import { createSupabaseRepos } from "./supabaseRepos";

const OfflineContext = createContext<SyncEngine | null>(null);

/** Creates one SyncEngine per signed-in user; tears it down on sign-out / user switch. */
export function OfflineProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  // Constructing an engine has no side effects; subscriptions start in the effect below.
  const engine = useMemo(
    () =>
      userId && getSupabase()
        ? new SyncEngine({
            userId,
            store: new SqliteQueueStore(),
            cache: new SqliteCacheStore(),
            transport: createRepoTransport({ repos: createSupabaseRepos(getSupabase()!), isOnline }),
          })
        : null,
    [userId],
  );

  useEffect(() => {
    if (!engine) return;
    engine.start();
    return () => engine.stop();
  }, [engine]);

  return <OfflineContext.Provider value={engine}>{children}</OfflineContext.Provider>;
}

/** The current user's sync engine, or null while signed out. */
export function useSyncEngine(): SyncEngine | null {
  return useContext(OfflineContext);
}

const noopSubscribe = () => () => {};
const SIGNED_OUT: SyncStatus = {
  state: "synced",
  online: true,
  pendingCount: 0,
  conflictCount: 0,
  failedCount: 0,
  lastSyncedAt: null,
  nextRetryAt: null,
  lastError: null,
};

/** Sync indicator state (offline / syncing / pending / conflict / error / synced). */
export function useSyncStatus(): SyncStatus {
  const engine = useSyncEngine();
  return useSyncExternalStore(
    engine?.subscribe ?? noopSubscribe,
    engine?.getStatus ?? (() => SIGNED_OUT),
  );
}
