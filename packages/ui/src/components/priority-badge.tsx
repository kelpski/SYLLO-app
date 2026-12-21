import type { PriorityLevelKey } from "@syllo/design-tokens";
import { ArrowDown, ArrowUp, Equal, Flame } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

const ICONS = { critical: Flame, high: ArrowUp, medium: Equal, low: ArrowDown } as const;

export interface PriorityBadgeProps extends ComponentProps<"span"> {
  level: PriorityLevelKey;
  /** Localised level name, e.g. t(`priority.levels.${level}`). */
  label: string;
  showIcon?: boolean;
  variant?: "soft" | "solid" | "dot";
}

export function PriorityBadge({ level, label, showIcon = true, variant = "soft", className, ...props }: PriorityBadgeProps) {
  const Icon = ICONS[level];
  if (variant === "dot") {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-caption font-medium text-foreground-secondary", className)} {...props}>
        <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: `var(--color-priority-${level})` }} />
        {label}
      </span>
    );
  }
  return (
    <span
      data-priority={level}
      className={cn("inline-flex h-6 items-center gap-1 rounded-full px-2 text-caption font-semibold whitespace-nowrap", className)}
      style={
        variant === "solid"
          ? { backgroundColor: `var(--color-priority-${level})`, color: `var(--color-priority-${level}-fg)` }
          : { backgroundColor: `var(--color-priority-${level}-soft)`, color: `var(--color-priority-${level}-text)` }
      }
      {...props}
    >
      {showIcon && <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />}
      {label}
    </span>
  );
}
