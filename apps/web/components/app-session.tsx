"use client";

import { createContext, useContext, type ReactNode } from "react";
import { displayPrefs, type AppSession } from "@/lib/data/defaults";

const Ctx = createContext<AppSession | null>(null);

export function AppSessionProvider({ value, children }: { value: AppSession; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppSession(): AppSession {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppSession outside AppSessionProvider");
  return v;
}

/** Timezone + display preferences used by date/time formatting. */
export function useRegion() {
  const s = useAppSession();
  return { timeZone: s.profile.timezone, ...displayPrefs(s.preferences) };
}
