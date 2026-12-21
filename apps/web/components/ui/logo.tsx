import { cn } from "./cn";

/** Wordmark placeholder. TODO(stage2): replace with the brand logo component from @syllo/ui. */
export function Logo({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight text-foreground", className)}>
      <span
        aria-hidden
        className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-[15px] font-bold text-primary-foreground shadow-sm"
      >
        S
      </span>
      {collapsed ? <span className="sr-only">Syllo</span> : <span className="text-[17px]">Syllo</span>}
    </span>
  );
}
