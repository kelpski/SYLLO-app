"use client";

import { useMemo, useSyncExternalStore } from "react";

let current = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    current = Date.now();
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time, refreshed every 30 s (shared timer). */
export function useNow(): Date {
  const ms = useSyncExternalStore(subscribe, () => current, () => current);
  return useMemo(() => new Date(ms), [ms]);
}
