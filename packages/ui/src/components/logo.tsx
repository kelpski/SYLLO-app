import { useId, type ComponentProps } from "react";
import { cn } from "../lib/cn";

export interface LogoMarkProps extends Omit<ComponentProps<"svg">, "children"> {
  size?: number;
  /** Accessible name; omit when the mark sits next to the wordmark (then it's decorative). */
  title?: string;
  /** "tile" = app-icon tile; "glyph" = the S alone in currentColor-friendly brand colours. */
  variant?: "tile" | "glyph";
}

/**
 * The Syllo mark: an "S" drawn as two stacked rounded strokes — the upper bowl like a planner
 * row, the lower bowl finishing in a check — with a sky-blue dot for "what's next".
 */
export function LogoMark({ size = 32, title, variant = "tile", className, ...props }: LogoMarkProps) {
  const id = useId().replace(/:/g, "");
  const s = "M24 12.5H17.5a4.5 4.5 0 0 0 0 9h5a4.5 4.5 0 0 1 0 9H14.5l-3-3";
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
        <linearGradient id={`${id}-s`} x1="11" y1="12" x2="27" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#635BFF" />
          <stop offset="1" stopColor="#B8A5FF" />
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
          <path d={s} fill="none" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="29.5" cy="12.5" r="2.3" fill="#58C4FF" />
        </>
      ) : (
        <>
          <path d={s} fill="none" stroke={`url(#${id}-s)`} strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="29.5" cy="12.5" r="2.4" fill="#58C4FF" />
        </>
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

/** Mark + "Syllo" wordmark. */
export function Logo({ size = 28, title = "Syllo", showWordmark = true, className, ...props }: LogoProps) {
  return (
    <span role="img" aria-label={title} className={cn("inline-flex items-center gap-2 select-none", className)} {...props}>
      <LogoMark size={size} />
      {showWordmark && (
        <span
          aria-hidden
          className="font-sans font-semibold tracking-[-0.03em] text-foreground"
          style={{ fontSize: Math.round(size * 0.72), lineHeight: 1 }}
        >
          Syllo
        </span>
      )}
    </span>
  );
}
