"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { TaskFormDialog, type TaskFormValues } from "@/components/tasks/task-form-dialog";

interface QuickAddContext {
  open: (defaults?: Partial<TaskFormValues>) => void;
}

const Ctx = createContext<QuickAddContext>({ open: () => {} });

export function useQuickAdd() {
  return useContext(Ctx);
}

/** True when focus is in a text field (single-key shortcuts must not fire there). */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "combobox";
}

/**
 * Global "add assignment" dialog. Opens from the top bar, the command palette, ⌘N / Ctrl+N
 * (where the browser allows it) and the single key "n".
 * Creation mode starts with a natural-language bar (`/api/v1/tasks/parse`) that fills the form for review.
 */
export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; defaults: Partial<TaskFormValues> }>({ open: false, defaults: {} });
  const open = useCallback((defaults: Partial<TaskFormValues> = {}) => setState({ open: true, defaults }), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key === "n" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        open();
      } else if (key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target) && !document.querySelector("[role=dialog]")) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <TaskFormDialog open={state.open} defaults={state.defaults} onOpenChange={(o) => setState((s) => ({ ...s, open: o }))} />
    </Ctx.Provider>
  );
}
