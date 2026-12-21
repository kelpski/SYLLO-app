"use client";
import { AnimatePresence, motion } from "motion/react";
import { CloudOff, TriangleExclamationPoint } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { useShouldReduceMotion } from "../lib/motion";
import { Button } from "./button";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Primary / secondary actions (buttons). */
  actions?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}

export function EmptyState({ icon, title, description, actions, size = "md", className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center text-center", size === "md" ? "gap-3 px-6 py-12" : "gap-2 px-4 py-8", className)}>
      {icon && (
        <div
          aria-hidden
          className={cn(
            "grid place-items-center rounded-[16px] bg-primary-soft text-primary-text",
            size === "md" ? "mb-1 size-12 [&_svg]:size-6" : "size-10 [&_svg]:size-5",
          )}
        >
          {icon}
        </div>
      )}
      <h3 className={cn(size === "md" ? "text-h4" : "text-body font-semibold")}>{title}</h3>
      {description && <p className="max-w-sm text-body text-foreground-secondary">{description}</p>}
      {actions && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title: ReactNode;
  description?: ReactNode;
  onRetry?: () => void;
  /** Required when `onRetry` is set, e.g. t("errors.retry"). */
  retryLabel?: ReactNode;
  retrying?: boolean;
  icon?: ReactNode;
  /** Extra actions (e.g. "Go to Home"). */
  actions?: ReactNode;
  className?: string;
}

export function ErrorState({ title, description, onRetry, retryLabel, retrying, icon, actions, className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}>
      <div aria-hidden className="mb-1 grid size-12 place-items-center rounded-[16px] bg-urgent-soft text-urgent-text [&_svg]:size-6">
        {icon ?? <TriangleExclamationPoint />}
      </div>
      <h3 className="text-h4">{title}</h3>
      {description && <p className="max-w-sm text-body text-foreground-secondary">{description}</p>}
      {(onRetry || actions) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button variant="outline" onClick={onRetry} loading={retrying}>
              {retryLabel}
            </Button>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export interface OfflineBannerProps {
  offline: boolean;
  message: ReactNode;
  /** e.g. pending sync count or a retry button. */
  action?: ReactNode;
  className?: string;
}

/** Slim banner announced politely to screen readers when connectivity drops. */
export function OfflineBanner({ offline, message, action, className }: OfflineBannerProps) {
  const reduce = useShouldReduceMotion();
  return (
    <div role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {offline && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
            transition={{ duration: reduce ? 0 : 0.2 }}
            className="overflow-hidden"
          >
            <div
              className={cn(
                "flex items-center gap-2.5 border-b border-warning/40 bg-warning-soft px-4 py-2 text-small text-warning-text",
                className,
              )}
            >
              <CloudOff className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">{message}</span>
              {action}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
