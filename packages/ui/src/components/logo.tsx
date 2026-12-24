import { useId, type ComponentProps } from "react";
import { cn } from "../lib/cn";

export interface LogoMarkProps extends Omit<ComponentProps<"svg">, "children"> {
  size?: number;
  /** Accessible name; omit when the mark sits next to the wordmark (then it's decorative). */
  title?: string;
  /** "tile" = app-icon tile; "glyph" = the Z alone in brand colours. */
  variant?: "tile" | "glyph";
}

/**
 * The Zerrlo mark: a rounded "Z" drawn as two strokes — the lavender upper stroke and the indigo
 * lower stroke, which finishes in a check ("zero missed homework").
 * Source SVGs: packages/design-tokens/brand/zerrlo-*.svg.
 */
export function LogoMark({ size = 32, title, variant = "tile", className, ...props }: LogoMarkProps) {
  const id = useId().replace(/:/g, "");
  // 32-unit artwork, drawn inside the 40-unit viewBox with 4 units of padding.
  const top = "M8.5 8H23.5L15.5 16";
  const bottom = "M16.5 16L8.5 24H19.5L24 19.5";
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn("shrink-0", className)}
      {...props}
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="4" y1="2" x2="38" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7A6CFF" />
          <stop offset="0.55" stopColor="#635BFF" />
          <stop offset="1" stopColor="#5148E5" />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="8" y1="16" x2="24" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7A73FF" />
          <stop offset="1" stopColor="#5148E5" />
        </linearGradient>
        <linearGradient id={`${id}-sheen`} x1="20" y1="0" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {variant === "tile" ? (
        <>
          <rect width="40" height="40" rx="11" fill={`url(#${id}-bg)`} />
          <rect width="40" height="40" rx="11" fill={`url(#${id}-sheen)`} />
          <g transform="translate(5.6 5.6) scale(0.9)" fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
            <path d={top} stroke="#DCD3FF" />
            <path d={bottom} stroke="#FFFFFF" />
          </g>
        </>
      ) : (
        <g transform="translate(4 4)" fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
          <path d={top} stroke="#B8A5FF" />
          <path d={bottom} stroke={`url(#${id}-s)`} />
        </g>
      )}
    </svg>
  );
}

export interface LogoProps extends ComponentProps<"span"> {
  size?: number;
  /** Accessible name for the whole logo (brand name, not translated). */
  title?: string;
  showWordmark?: boolean;
}

/** Mark + "Zerrlo" wordmark. */
export function Logo({ size = 28, title = "Zerrlo", showWordmark = true, className, ...props }: LogoProps) {
  return (
    <span role="img" aria-label={title} className={cn("inline-flex items-center gap-2 select-none", className)} {...props}>
      <LogoMark size={size} />
      {showWordmark && (
        <span
          aria-hidden
          className="font-sans font-semibold tracking-[-0.03em] text-foreground"
          style={{ fontSize: Math.round(size * 0.72), lineHeight: 1 }}
        >
          Zerrlo
        </span>
      )}
    </span>
  );
}
