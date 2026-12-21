"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn, focusRing } from "../lib/cn";
import { Spinner } from "./spinner";

export const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium",
    "transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-standard",
    "active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
    focusRing,
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground shadow-xs hover:bg-primary-hover",
        secondary: "bg-background-secondary text-foreground hover:bg-hover",
        ghost: "text-foreground hover:bg-hover",
        outline: "border border-border-strong bg-card text-foreground shadow-xs hover:bg-hover",
        destructive: "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90",
        ai: [
          "text-white shadow-glow-ai",
          "bg-[linear-gradient(120deg,var(--color-primary)_0%,#7E6BFF_55%,#4FA9F0_100%)]",
          "hover:brightness-110",
        ],
        link: "h-auto p-0 text-primary-text underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 rounded-[10px] px-3 text-small [&_svg]:size-4",
        md: "h-10 rounded-control px-4 text-body [&_svg]:size-[18px]",
        lg: "h-12 rounded-control px-5 text-body-lg [&_svg]:size-5",
      },
      fullWidth: { true: "w-full" },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonVariants>;

export interface ButtonProps extends ComponentProps<"button">, ButtonVariantProps {
  /** Render the child element (e.g. a Next.js Link) with button styles. */
  asChild?: boolean;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
  /** Optional text shown instead of children while loading (e.g. t("common.states.saving")). */
  loadingText?: ReactNode;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export function Button({
  className,
  variant,
  size,
  fullWidth,
  asChild = false,
  loading = false,
  loadingText,
  leadingIcon,
  trailingIcon,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size, fullWidth }), className);
  if (asChild) {
    return (
      <Slot.Root data-syllo-focus-ring="" className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? "button"}
      data-syllo-focus-ring=""
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner /> : leadingIcon}
      {loading && loadingText !== undefined ? loadingText : children}
      {!loading && trailingIcon}
    </button>
  );
}

const iconButtonSizes = {
  sm: "size-8 rounded-[10px] [&_svg]:size-4",
  md: "size-10 rounded-control [&_svg]:size-[18px]",
  lg: "size-12 rounded-control [&_svg]:size-5",
} as const;

export interface IconButtonProps extends Omit<ButtonProps, "leadingIcon" | "trailingIcon" | "loadingText" | "size" | "fullWidth"> {
  /** Required accessible name (icon-only buttons have no visible text). */
  label: string;
  size?: keyof typeof iconButtonSizes;
}

export function IconButton({ label, size = "md", variant = "ghost", className, children, ...props }: IconButtonProps) {
  return (
    <Button aria-label={label} variant={variant} className={cn("px-0", iconButtonSizes[size], className)} {...props}>
      {children}
    </Button>
  );
}
