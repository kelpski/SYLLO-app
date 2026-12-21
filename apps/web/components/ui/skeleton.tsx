import { cn } from "./cn";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("syllo-skeleton rounded-lg", className)} />;
}
