/**
 * Wires the pure MutationQueue to the device: persistent SQLite storage, connectivity
 * (NetInfo), app foregrounding (AppState) and retry timers.
 */
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import * as Crypto from "expo-crypto";
import { AppState, type NativeEventSubscription } from "react-native";

import { invalidate, notifyCacheWrite } from "../data/queryBus";
import { applyResultToCache, INVALIDATES } from "./cacheSync";
import { ignoreFailure } from "../ignoreFailure";
import { MutationQueue } from "./queue";
import { deriveSyncStatus, type SyncStatus } from "./syncStatus";
import type { CacheStore, Mutation, NewMutation, QueueStore, Transport } from "./types";

export interface SyncEngineDeps {
  userId: string;
  store: QueueStore;
  cache: CacheStore;
  transport: Transport;
}

function netOnline(s: NetInfoState): boolean {
  return s.isConnected !== false && s.isInternetReachable !== false;
}

export class SyncEngine {
  readonly queue: MutationQueue;
  readonly cache: CacheStore;
  readonly userId: string;
  private readonly transport: Transport;
  private online = true;
  private status: SyncStatus;
  private listeners = new Set<() => void>();
  private unsubs: (() => void)[] = [];
  private appStateSub: NativeEventSubscription | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: SyncEngineDeps) {
    this.userId = deps.userId;
    this.cache = deps.cache;
    // Mirror accepted writes into the local list snapshots.
    this.transport = async (m) => {
      const result = await deps.transport(m);
      const key = await ignoreFailure(applyResultToCache(deps.cache, m, result), "mirror a synced write into the cache; the next fetch refreshes it");
      if (key) notifyCacheWrite(key);
      if (result.kind === "ok" || result.kind === "conflict") invalidate(...INVALIDATES[m.entity]);
      return result;
    };
    this.queue = new MutationQueue({
      store: deps.store,
      userId: deps.userId,
      generateId: () => Crypto.randomUUID(),
    });
    this.status = deriveSyncStatus(this.queue.getSummary(), this.online);
  }

  start(): void {
    void this.queue.init().then(() => this.drain());
    this.unsubs.push(
      this.queue.subscribe(() => {
        this.recompute();
        this.scheduleRetry();
      }),
    );
    this.unsubs.push(
      NetInfo.addEventListener((s) => {
        const was = this.online;
        this.online = netOnline(s);
        this.recompute();
        if (!was && this.online) void this.drain();
      }),
    );
    this.appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") void this.drain();
    });
  }

  stop(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.appStateSub?.remove();
    this.appStateSub = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  async enqueue(m: Omit<NewMutation, "userId">): Promise<Mutation> {
    const mutation = await this.queue.enqueue({ ...m, userId: this.userId });
    void this.drain();
    return mutation;
  }

  drain() {
    if (!this.online) return Promise.resolve(null);
    return this.queue.drain(this.transport);
  }

  /** Signing out: remove this user's local cache (and, only if confirmed by the user, unsynced changes). */
  async clearLocalData({ includeUnsynced }: { includeUnsynced: boolean }): Promise<void> {
    await this.cache.clearUser(this.userId);
    if (includeUnsynced) {
      for (const m of await this.queue.list()) await this.queue.discard(m.id);
    }
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getStatus = (): SyncStatus => this.status;

  private recompute() {
    const next = deriveSyncStatus(this.queue.getSummary(), this.online);
    const prev = this.status;
    const same = (Object.keys(next) as (keyof SyncStatus)[]).every((k) => next[k] === prev[k]);
    if (same) return;
    this.status = next;
    for (const l of this.listeners) l();
  }

  private scheduleRetry() {
    const at = this.queue.getSummary().nextAttemptAt;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (at == null) return;
    this.retryTimer = setTimeout(() => void this.drain(), Math.max(0, at - Date.now()) + 50);
  }
}
