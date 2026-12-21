import type { ReactNode } from "react";

export function AuthHeading({ title, subtitle }: { title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="space-y-2">
      <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-foreground">{title}</h1>
      {subtitle ? <p className="text-[15px] text-foreground-secondary">{subtitle}</p> : null}
    </div>
  );
}
