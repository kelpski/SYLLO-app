"use client";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn";

export function RadioGroup({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root className={cn("grid gap-2.5", className)} {...props} />;
}

export function RadioGroupItem({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-syllo-focus-ring=""
      className={cn(
        "peer grid size-5 shrink-0 place-items-center rounded-full border border-border-strong bg-card shadow-xs",
        "transition-colors duration-150 hover:border-primary/60 data-[state=checked]:border-primary",
        "disabled:cursor-not-allowed disabled:opacity-50",
        focusRing,
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator className="block size-2.5 rounded-full bg-primary motion-safe:animate-scale-in" />
    </RadioGroupPrimitive.Item>
  );
}

/** Large selectable card option (onboarding questions, settings). */
export function RadioCard({ className, children, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-syllo-focus-ring=""
      className={cn(
        "flex w-full items-center gap-3 rounded-[14px] border border-border bg-card p-4 text-left text-body shadow-xs",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-standard hover:border-border-strong",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary-soft data-[state=checked]:shadow-[0_0_0_1px_var(--color-primary)]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        focusRing,
        className,
      )}
      {...props}
    >
      {children}
    </RadioGroupPrimitive.Item>
  );
}
