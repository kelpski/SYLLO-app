"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { TABLE_KEYS } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";

/**
 * Live sync: Supabase Realtime change feeds (RLS-filtered to the student's rows) invalidate the
 * matching TanStack Query caches, so edits from the phone appear here without a reload.
 */
export function RealtimeSync({ userId }: { userId: string }) {
  const db = useSupabase();
  const qc = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<string>();
    const flush = () => {
      for (const root of pending) void qc.invalidateQueries({ queryKey: [root] });
      pending.clear();
      timer = null;
    };
    const channel = db.channel(`syllo-sync-${userId}`);
    for (const table of Object.keys(TABLE_KEYS)) {
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `user_id=eq.${userId}` }, () => {
        for (const root of TABLE_KEYS[table] ?? []) pending.add(root);
        // Batch bursts (bulk edits) into one refetch.
        if (!timer) timer = setTimeout(flush, 250);
      });
    }
    channel.subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void db.removeChannel(channel);
    };
  }, [db, qc, userId]);
  return null;
}
