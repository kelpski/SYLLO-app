import type { ReactNode } from "react";

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-foreground">{title}</h1>
        {description ? <p className="text-[15px] text-foreground-secondary">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}
