import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

/** Loading placeholder. Decorative — pair with an accessible loading status on the region. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      data-slot="skeleton"
      className={cn("skeleton-shimmer motion-safe:animate-shimmer rounded-[10px]", className)}
      {...props}
    />
  );
}
