import { clsx, type ClassValue } from "clsx";
import { TYPE_SCALE_KEYS } from "@syllo/design-tokens";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge that knows Syllo's custom theme scale, so `text-body` (font size) is not
 * mistaken for a text colour and dropped when merged with `text-foreground`.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [...TYPE_SCALE_KEYS],
      radius: ["control", "card"],
      shadow: ["card", "elevated", "popover", "focus", "glow-ai"],
      ease: ["standard", "emphasized"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Shared focus ring for interactive elements. */
export const focusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
