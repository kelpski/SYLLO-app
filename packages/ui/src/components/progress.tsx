"use client";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { useShouldReduceMotion } from "../lib/motion";

/** Clamp `value` into [0, max] and return the percentage (0–100). NaN → 0. */
export function clampProgress(value: number, max = 100): { value: number; percent: number } {
  const safeMax = max > 0 ? max : 100;
  const v = Number.isFinite(value) ? Math.min(Math.max(value, 0), safeMax) : 0;
  return { value: v, percent: (v / safeMax) * 100 };
}

export interface ProgressRingProps {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  /** Accessible name, e.g. t("dashboard.overview.title"). */
  label: string;
  /** Screen-reader value text, e.g. "3 of 5 tasks". Defaults to the rounded percentage. */
  valueText?: string;
  /** Centre content. Defaults to the rounded percentage; pass `null` for none. */
  children?: ReactNode;
  /** Ring colour (CSS colour); defaults to primary. */
  color?: string;
  trackColor?: string;
  className?: string;
}

/** Animated SVG progress ring with tabular-number label. */
export function ProgressRing({
  value,
  max = 100,
  size = 64,
  strokeWidth = 6,
  label,
  valueText,
  children,
  color = "var(--color-primary)",
  trackColor = "var(--color-background-secondary)",
  className,
}: ProgressRingProps) {
  const reduce = useShouldReduceMotion();
  const { value: clamped, percent } = clampProgress(value, max);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - percent / 100);
  const rounded = Math.round(percent);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={valueText ?? `${rounded}%`}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={trackColor} strokeWidth={strokeWidth} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: offset }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 24 }}
          style={{ strokeDashoffset: offset }}
          data-testid="progress-ring-indicator"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-small font-semibold tabular-nums" aria-hidden>
        {children === undefined ? `${rounded}%` : children}
      </span>
    </div>
  );
}

export interface ProgressBarProps {
  value: number;
  max?: number;
  label: string;
  valueText?: string;
  size?: "sm" | "md";
  tone?: "primary" | "success" | "warning" | "urgent" | "ai";
  className?: string;
}

const TONES = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  urgent: "bg-urgent",
  ai: "bg-[linear-gradient(90deg,var(--color-primary),var(--color-ai))]",
} as const;

export function ProgressBar({ value, max = 100, label, valueText, size = "sm", tone = "primary", className }: ProgressBarProps) {
  const reduce = useShouldReduceMotion();
  const { value: clamped, percent } = clampProgress(value, max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-valuetext={valueText ?? `${Math.round(percent)}%`}
      className={cn("w-full overflow-hidden rounded-full bg-background-secondary", size === "sm" ? "h-1.5" : "h-2.5", className)}
    >
      <motion.div
        className={cn("h-full rounded-full", TONES[tone])}
        initial={false}
        animate={{ width: `${percent}%` }}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 140, damping: 26 }}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
