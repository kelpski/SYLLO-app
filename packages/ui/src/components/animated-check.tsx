"use client";
import { AnimatePresence, motion } from "motion/react";
import { springs } from "@syllo/design-tokens";
import { useState, type ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn";
import { useShouldReduceMotion } from "../lib/motion";

const SIZES = { sm: 18, md: 22, lg: 28 } as const;

export interface AnimatedCheckProps extends Omit<ComponentProps<"button">, "onChange" | "children"> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Required accessible name, e.g. t("common.a11y.markComplete", { title }). */
  label: string;
  size?: keyof typeof SIZES;
  /** Ring/fill colour (any CSS colour, e.g. "var(--color-subject-teal)"). Defaults to primary. */
  color?: string;
}

/**
 * Circular task-completion control with a spring check-draw animation.
 * Behaves as a checkbox for assistive technology (role="checkbox", aria-checked).
 */
export function AnimatedCheck({
  checked: checkedProp,
  defaultChecked = false,
  onCheckedChange,
  label,
  size = "md",
  color = "var(--color-primary)",
  className,
  disabled,
  onClick,
  style,
  ...props
}: AnimatedCheckProps) {
  const [uncontrolled, setUncontrolled] = useState(defaultChecked);
  const isControlled = checkedProp !== undefined;
  const checked = isControlled ? checkedProp : uncontrolled;
  const reduce = useShouldReduceMotion();
  const px = SIZES[size];

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-state={checked ? "checked" : "unchecked"}
      data-syllo-focus-ring=""
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        const next = !checked;
        if (!isControlled) setUncontrolled(next);
        onCheckedChange?.(next);
      }}
      style={{ width: px, height: px, ...style }}
      className={cn(
        "group relative inline-grid shrink-0 place-items-center rounded-full",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "before:absolute before:-inset-2.5 before:content-['']", // ≥ 44px touch target
        focusRing,
        className,
      )}
      {...props}
    >
      <svg viewBox="0 0 24 24" width={px} height={px} aria-hidden className="overflow-visible">
        <circle
          cx="12"
          cy="12"
          r="10.5"
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          className="opacity-60 transition-opacity duration-150 group-hover:opacity-100"
        />
        <AnimatePresence initial={false}>
          {checked && (
            <motion.circle
              key="fill"
              cx="12"
              cy="12"
              r="11.4"
              fill={color}
              initial={reduce ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
              transition={reduce ? { duration: 0 } : springs.bouncy}
              style={{ transformOrigin: "12px 12px" }}
            />
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {checked && (
            <motion.path
              key="check"
              d="M7.2 12.4l3.1 3.1 6.5-6.7"
              fill="none"
              stroke="white"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? { pathLength: 1, opacity: 0 } : { pathLength: 0, opacity: 1 }}
              animate={{ pathLength: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={reduce ? { duration: 0 } : { duration: 0.24, ease: [0.16, 1, 0.3, 1], delay: 0.06 }}
            />
          )}
        </AnimatePresence>
      </svg>
    </button>
  );
}
