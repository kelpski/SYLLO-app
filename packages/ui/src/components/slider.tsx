"use client";
import { Slider as SliderPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn";

export interface SliderProps extends ComponentProps<typeof SliderPrimitive.Root> {
  /** Accessible label for each thumb (one per value). */
  thumbLabels?: string[];
}

export function Slider({ className, thumbLabels, value, defaultValue, ...props }: SliderProps) {
  const count = (value ?? defaultValue ?? [0]).length;
  return (
    <SliderPrimitive.Root
      value={value}
      defaultValue={defaultValue}
      className={cn("relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50", className)}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-background-secondary">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" />
      </SliderPrimitive.Track>
      {Array.from({ length: count }, (_, i) => (
        <SliderPrimitive.Thumb
          key={`thumb-${i}`}
          aria-label={thumbLabels?.[i]}
          data-syllo-focus-ring=""
          className={cn(
            "block size-5 rounded-full border-2 border-primary bg-card shadow-card transition-transform duration-150 hover:scale-110",
            focusRing,
          )}
        />
      ))}
    </SliderPrimitive.Root>
  );
}
