import { createContext, useContext, type ReactNode } from "react";

import { useFocusTimerStateInternal } from "./useFocusTimer";

type Value = ReturnType<typeof useFocusTimerStateInternal>;
const Ctx = createContext<Value | null>(null);

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const value = useFocusTimerStateInternal();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFocusTimer(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFocusTimer must be used inside <FocusTimerProvider>.");
  return v;
}
