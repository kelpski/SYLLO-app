"use client";

import type { TaskRow } from "@syllo/database";
import { useEffect, type RefObject } from "react";
import { isTypingTarget } from "@/components/shell/quick-add";
import type { useTaskActions } from "@/lib/tasks/use-task-actions";

/**
 * Gmail-style list shortcuts (j/k, x, c, Enter, #, Esc, ?, /). They are ignored while typing or
 * when a dialog is open; the focused row is kept scrolled into view.
 */
export function useTaskShortcuts({
  flat,
  focusIndex,
  setFocusIndex,
  selectedCount,
  actions,
  searchRef,
  rowRefs,
  toggleSelect,
  clearSelection,
  openTask,
  requestBulkDelete,
  requestDelete,
  openShortcuts,
}: {
  flat: TaskRow[];
  focusIndex: number;
  setFocusIndex: (fn: (i: number) => number) => void;
  selectedCount: number;
  actions: ReturnType<typeof useTaskActions>;
  searchRef: RefObject<HTMLInputElement | null>;
  rowRefs: RefObject<Map<string, HTMLLIElement>>;
  toggleSelect: (id: string) => void;
  clearSelection: () => void;
  openTask: (id: string) => void;
  requestBulkDelete: () => void;
  requestDelete: (task: TaskRow) => void;
  openShortcuts: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (isTypingTarget(e.target) || document.querySelector("[role=dialog],[role=alertdialog]")) return;
      const focused = flat[focusIndex];
      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          setFocusIndex((i) => Math.min(flat.length - 1, i + 1));
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          setFocusIndex((i) => Math.max(0, i - 1));
          break;
        case "x":
          if (focused) toggleSelect(focused.id);
          break;
        case "Enter":
        case "o":
        case "e":
          if (focused) openTask(focused.id);
          break;
        case "c":
          if (focused) void (focused.status === "completed" ? actions.reopen(focused) : actions.complete(focused));
          break;
        case "#":
        case "Delete":
          if (selectedCount) requestBulkDelete();
          else if (focused) requestDelete(focused);
          break;
        case "Escape":
          clearSelection();
          break;
        case "?":
          openShortcuts();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, flat, focusIndex, selectedCount, setFocusIndex, searchRef, toggleSelect, clearSelection, openTask, requestBulkDelete, requestDelete, openShortcuts]);

  useEffect(() => {
    const task = flat[focusIndex];
    if (task) rowRefs.current.get(task.id)?.scrollIntoView({ block: "nearest" });
  }, [focusIndex, flat, rowRefs]);
}
