"use client";
import { motion } from "motion/react";
import { springs } from "@syllo/design-tokens";
import { ToggleGroup } from "radix-ui";
import { useId, type ReactNode } from "react";
import { cn, focusRing } from "../lib/cn";
import { useShouldReduceMotion } from "../lib/motion";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Accessible label when `label` is icon-only. */
  ariaLabel?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Accessible name for the group. */
  "aria-label": string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  className?: string;
}

/** iOS-style segmented control (single selection, never empty) with a sliding indicator. */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onValueChange,
  size = "md",
  fullWidth,
  className,
  ...aria
}: SegmentedControlProps<T>) {
  const layoutId = useId();
  const reduce = useShouldReduceMotion();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      aria-label={aria["aria-label"]}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-[12px] bg-background-secondary p-1",
        fullWidth && "flex w-full",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            aria-label={option.ariaLabel}
            data-syllo-focus-ring=""
            className={cn(
              "relative inline-flex flex-1 items-center justify-center gap-1.5 rounded-[9px] font-medium whitespace-nowrap",
              "text-foreground-secondary transition-colors duration-150 hover:text-foreground data-[state=on]:text-foreground",
              "disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
              size === "sm" ? "h-7 px-2.5 text-small" : "h-8 px-3 text-small",
              focusRing,
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${layoutId}`}
                transition={reduce ? { duration: 0 } : springs.snappy}
                className="absolute inset-0 rounded-[9px] bg-card shadow-card dark:bg-elevated"
                aria-hidden
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </ToggleGroup.Item>
        );
      })}
    </ToggleGroup.Root>
  );
}
