"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/lib/api/client";

const KEY = "syllo-priority-recalc-at";
const MIN_INTERVAL_MS = 10 * 60_000;
const MAX_TIMER_MS = 6 * 3_600_000;

/**
 * Keeps stored task priorities fresh: recalculates on load (at most every 10 min per tab), when
 * the tab becomes visible again, and exactly when the next level change is due (a deadline passing
 * makes a task CRITICAL). Display never depends on this — see `effectivePriority` — but stored
 * levels feed sorting on other devices, widgets and reminders.
 */
export function PriorityRefresher() {
  const qc = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const run = async (force = false) => {
      const last = Number(sessionStorage.getItem(KEY) ?? 0);
      if (!force && Date.now() - last < MIN_INTERVAL_MS) return;
      sessionStorage.setItem(KEY, String(Date.now()));
      try {
        const res = await api.post<{ updated: number; nextChangeAt: string | null }>("/api/v1/planning/recalculate");
        if (cancelled) return;
        if (res.updated > 0) void qc.invalidateQueries({ queryKey: ["tasks"] });
        if (timer) clearTimeout(timer);
        if (res.nextChangeAt) {
          const delay = Math.min(MAX_TIMER_MS, Math.max(30_000, Date.parse(res.nextChangeAt) - Date.now() + 5_000));
          timer = setTimeout(() => void run(true), delay);
        }
      } catch {
        // Offline / not configured: display still derives overdue ⇒ critical locally.
      }
    };
    void run();
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [qc]);
  return null;
}
