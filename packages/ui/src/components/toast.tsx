"use client";
import { cva } from "class-variance-authority";
import { CircleCheck, Info, TriangleExclamationPoint, Undo2, X } from "lucide-react";
import { Toast as ToastPrimitive } from "radix-ui";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, focusRing } from "../lib/cn";

export type ToastVariant = "default" | "success" | "warning" | "error" | "ai";

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  variant?: ToastVariant;
  /** ms; default 5000 (8000 when an undo action is present). */
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
    /** Describes how to achieve the action another way (Radix requirement for screen readers). */
    altText?: string;
  };
  /** Shorthand for a reversible action ("Task completed · Undo"). */
  undo?: {
    label: string;
    onUndo: () => void;
    altText?: string;
  };
  id?: string;
}

interface ToastRecord extends ToastOptions {
  id: string;
  open: boolean;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export interface ToastProviderProps {
  children: ReactNode;
  /** Accessible label of the toast region, e.g. t("common.a11y.notifications"). */
  label: string;
  /** Accessible label of each toast's close button, e.g. t("common.actions.close"). */
  closeLabel: string;
  /** Max toasts visible at once. */
  limit?: number;
}

const ICONS: Record<ToastVariant, ReactNode> = {
  default: null,
  success: <CircleCheck className="size-5 text-success-text" aria-hidden />,
  warning: <TriangleExclamationPoint className="size-5 text-warning-text" aria-hidden />,
  error: <TriangleExclamationPoint className="size-5 text-urgent-text" aria-hidden />,
  ai: <Info className="size-5 text-ai-text" aria-hidden />,
};

const toastVariants = cva(
  [
    "group pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-[16px] border border-border bg-popover p-4 pr-10 text-foreground shadow-popover",
    "data-[state=open]:animate-slide-up data-[state=closed]:animate-fade-out",
    "data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform data-[swipe=end]:animate-fade-out",
  ],
  {
    variants: {
      variant: {
        default: "",
        success: "",
        warning: "",
        error: "border-urgent/30",
        ai: "border-primary/25",
      },
    },
  },
);

let counter = 0;

/** Toast system with Undo support. Wrap the app once; call `useToast().toast({...})`. */
export function ToastProvider({ children, label, closeLabel, limit = 3 }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const removeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    setToasts((all) => all.map((t) => (t.id === id ? { ...t, open: false } : t)));
    // Keep the record for the exit animation, then remove it.
    const timer = setTimeout(() => {
      setToasts((all) => all.filter((t) => t.id !== id));
      removeTimers.current.delete(id);
    }, 400);
    removeTimers.current.set(id, timer);
  }, []);

  const toast = useCallback(
    (options: ToastOptions) => {
      const id = options.id ?? `toast-${++counter}`;
      setToasts((all) => {
        const next = [...all.filter((t) => t.id !== id), { ...options, id, open: true }];
        return next.slice(-limit);
      });
      return id;
    },
    [limit],
  );

  const dismissAll = useCallback(() => {
    setToasts((all) => all.map((t) => ({ ...t, open: false })));
  }, []);

  const value = useMemo(() => ({ toast, dismiss, dismissAll }), [toast, dismiss, dismissAll]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider label={label} swipeDirection="right">
        {children}
        {toasts.map((t) => {
          const variant = t.variant ?? "default";
          return (
            <ToastPrimitive.Root
              key={t.id}
              open={t.open}
              onOpenChange={(open) => {
                if (!open) dismiss(t.id);
              }}
              duration={t.duration ?? (t.undo ? 8000 : 5000)}
              className={toastVariants({ variant })}
            >
              {ICONS[variant] && <span className="mt-0.5 shrink-0">{ICONS[variant]}</span>}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <ToastPrimitive.Title className="text-body font-medium">{t.title}</ToastPrimitive.Title>
                {t.description && (
                  <ToastPrimitive.Description className="text-small text-foreground-secondary">
                    {t.description}
                  </ToastPrimitive.Description>
                )}
              </div>
              {t.undo && (
                <ToastPrimitive.Action
                  altText={t.undo.altText ?? t.undo.label}
                  onClick={() => {
                    t.undo?.onUndo();
                    dismiss(t.id);
                  }}
                  data-syllo-focus-ring=""
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1.5 self-center rounded-[10px] px-2.5 text-small font-semibold text-primary-text hover:bg-primary-soft",
                    focusRing,
                  )}
                >
                  <Undo2 className="size-4" aria-hidden />
                  {t.undo.label}
                </ToastPrimitive.Action>
              )}
              {t.action && (
                <ToastPrimitive.Action
                  altText={t.action.altText ?? t.action.label}
                  onClick={() => {
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                  data-syllo-focus-ring=""
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center self-center rounded-[10px] border border-border px-2.5 text-small font-medium hover:bg-hover",
                    focusRing,
                  )}
                >
                  {t.action.label}
                </ToastPrimitive.Action>
              )}
              <ToastPrimitive.Close
                aria-label={closeLabel}
                data-syllo-focus-ring=""
                className={cn(
                  "absolute top-3 right-3 grid size-6 place-items-center rounded-[8px] text-foreground-muted opacity-70 transition hover:bg-hover hover:opacity-100",
                  focusRing,
                )}
              >
                <X className="size-3.5" aria-hidden />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed right-0 bottom-0 z-[100] flex max-h-dvh w-full flex-col gap-2 p-4 outline-none sm:max-w-sm" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
