import { useId, type ComponentProps } from "react";
import { cn } from "../lib/cn";

export interface AiGlyphProps extends Omit<ComponentProps<"span">, "children"> {
  size?: number;
  /** Gentle pulse + glow. Automatically static under prefers-reduced-motion / data-reduced-motion. */
  animated?: boolean;
  /** Accessible label; decorative when omitted. */
  label?: string;
}

/** Syllo AI symbol: a soft four-point spark in indigo → lavender → sky with a subtle glow. */
export function AiGlyph({ size = 24, animated = true, label, className, ...props }: AiGlyphProps) {
  const id = useId().replace(/:/g, "");
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-[8%] rounded-full bg-[radial-gradient(circle,rgba(88,196,255,0.55),rgba(99,91,255,0.25)_55%,transparent_72%)] blur-[3px]",
          animated && "motion-safe:animate-ai-pulse",
        )}
      />
      <svg viewBox="0 0 24 24" width={size} height={size} className="relative" aria-hidden>
        <defs>
          <linearGradient id={`${id}-g`} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#635BFF" />
            <stop offset="0.55" stopColor="#B8A5FF" />
            <stop offset="1" stopColor="#58C4FF" />
          </linearGradient>
        </defs>
        <g className={cn(animated && "origin-center motion-safe:animate-ai-orbit")} style={{ transformBox: "fill-box" }}>
          <path
            d="M12 2.5c.55 4.6 2.4 6.95 7.5 9.5-5.1 2.55-6.95 4.9-7.5 9.5-.55-4.6-2.4-6.95-7.5-9.5 5.1-2.55 6.95-4.9 7.5-9.5Z"
            fill={`url(#${id}-g)`}
          />
        </g>
        <path d="M19 2.75c.2 1.5.75 2.1 2.25 2.5-1.5.4-2.05 1-2.25 2.5-.2-1.5-.75-2.1-2.25-2.5 1.5-.4 2.05-1 2.25-2.5Z" fill="#58C4FF" />
      </svg>
    </span>
  );
}
