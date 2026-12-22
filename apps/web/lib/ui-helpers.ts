"use client";

import { buttonVariants, cn, type ButtonVariantProps } from "@syllo/ui";

/** Button styles for non-button elements in Client Components (Server Components: use <Button asChild>). */
export function buttonClasses(
  variant: NonNullable<ButtonVariantProps["variant"]> = "primary",
  size: NonNullable<ButtonVariantProps["size"]> = "md",
  className?: string,
): string {
  return cn(buttonVariants({ variant, size }), className);
}
