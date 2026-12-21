import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface StepItem {
  id: string;
  label: ReactNode;
}

export interface ProgressStepsProps {
  steps: readonly StepItem[];
  /** Zero-based index of the current step. */
  current: number;
  /** e.g. t("onboarding.progress", { current: 3, total: 8 }). */
  progressLabel?: ReactNode;
  /** Show step labels (desktop); otherwise segmented bar only. */
  showLabels?: boolean;
  /** Accessible name of the list, e.g. the onboarding title. */
  "aria-label"?: string;
  className?: string;
}

/** Onboarding progress: segmented bar (+ optional labelled steps). */
export function ProgressSteps({ steps, current, progressLabel, showLabels = false, className, ...aria }: ProgressStepsProps) {
  const index = Math.min(Math.max(current, 0), Math.max(steps.length - 1, 0));
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {progressLabel && <p className="text-caption font-medium text-foreground-secondary tabular-nums">{progressLabel}</p>}
      <ol aria-label={aria["aria-label"]} className={cn("flex", showLabels ? "gap-3" : "gap-1.5")}>
        {steps.map((step, i) => {
          const state = i < index ? "complete" : i === index ? "current" : "upcoming";
          return (
            <li
              key={step.id}
              aria-current={state === "current" ? "step" : undefined}
              data-state={state}
              className="flex min-w-0 flex-1 flex-col gap-2"
            >
              <span
                aria-hidden
                className={cn(
                  "h-1 rounded-full transition-colors duration-300 ease-standard",
                  state === "upcoming" ? "bg-border" : "bg-primary",
                )}
              />
              {showLabels ? (
                <span
                  className={cn(
                    "flex items-center gap-1.5 truncate text-caption font-medium",
                    state === "upcoming" ? "text-foreground-muted" : "text-foreground",
                  )}
                >
                  {state === "complete" && <Check className="size-3.5 text-primary-text" aria-hidden />}
                  {step.label}
                </span>
              ) : (
                <span className="sr-only">{step.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export { ProgressSteps as Stepper };
