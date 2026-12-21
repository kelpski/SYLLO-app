"use client";
import { subjectColorFor } from "@syllo/design-tokens";
import { Avatar as AvatarPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../lib/cn";

const SIZES = { xs: "size-6 text-[10px]", sm: "size-8 text-caption", md: "size-10 text-small", lg: "size-14 text-h4" } as const;

/** Up to two initials from a display name ("Elza Ozola" → "EO"). */
export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toLocaleUpperCase();
}

export interface AvatarProps extends ComponentProps<typeof AvatarPrimitive.Root> {
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
}

export function Avatar({ name, src, size = "md", className, ...props }: AvatarProps) {
  const colorKey = subjectColorFor(name);
  return (
    <AvatarPrimitive.Root
      className={cn("relative inline-flex shrink-0 overflow-hidden rounded-full select-none", SIZES[size], className)}
      {...props}
    >
      {src && <AvatarPrimitive.Image src={src} alt={name} className="size-full object-cover" />}
      <AvatarPrimitive.Fallback
        delayMs={src ? 400 : 0}
        aria-label={name}
        role="img"
        className="flex size-full items-center justify-center font-semibold"
        style={{ backgroundColor: `var(--color-subject-${colorKey}-soft)`, color: `var(--color-subject-${colorKey}-text)` }}
      >
        <span aria-hidden>{initialsFor(name)}</span>
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}
