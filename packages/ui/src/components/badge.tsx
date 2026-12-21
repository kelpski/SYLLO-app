import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full font-medium [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        neutral: "bg-background-secondary text-foreground-secondary",
        primary: "bg-primary-soft text-primary-text",
        secondary: "bg-secondary-soft text-secondary-text",
        ai: "bg-ai-soft text-ai-text",
        success: "bg-success-soft text-success-text",
        warning: "bg-warning-soft text-warning-text",
        urgent: "bg-urgent-soft text-urgent-text",
        solid: "bg-primary text-primary-foreground",
        outline: "border border-border text-foreground-secondary",
      },
      size: {
        sm: "h-5 px-2 text-caption",
        md: "h-6 px-2.5 text-small",
      },
    },
    defaultVariants: { variant: "neutral", size: "sm" },
  },
);

export interface BadgeProps extends ComponentProps<"span">, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}
