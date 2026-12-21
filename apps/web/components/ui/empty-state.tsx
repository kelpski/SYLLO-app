import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";

export function EmptyState({
  icon: Icon,
  title,
  description,
  badge,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center", className)}>
      {Icon ? (
        <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl border border-border bg-card shadow-sm">
          <Icon aria-hidden className="h-6 w-6 text-primary-text" />
        </div>
      ) : null}
      {badge ? (
        <span className="mb-3 rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary-text">{badge}</span>
      ) : null}
      <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
      {description ? <p className="mt-2 text-sm leading-relaxed text-foreground-secondary">{description}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
