import type { ReactNode } from "react";
import { Check } from "lucide-react";

export function Checkbox({
  id,
  name,
  label,
  hint,
  error,
  defaultChecked,
}: {
  id: string;
  name: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | undefined;
  defaultChecked?: boolean;
}) {
  const describedById = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1">
      <div className="flex items-start gap-3">
        <span className="relative mt-0.5 grid h-5 w-5 shrink-0 place-items-center">
          <input
            id={id}
            name={name}
            type="checkbox"
            defaultChecked={defaultChecked}
            aria-invalid={Boolean(error)}
            aria-describedby={describedById}
            className="peer h-5 w-5 cursor-pointer appearance-none rounded-md border border-border-strong bg-card transition-colors checked:border-primary checked:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[invalid=true]:border-urgent"
          />
          <Check aria-hidden className="pointer-events-none absolute h-3.5 w-3.5 text-primary-foreground opacity-0 peer-checked:opacity-100" strokeWidth={3} />
        </span>
        <label htmlFor={id} className="text-sm leading-snug text-foreground-secondary">
          {label}
        </label>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="pl-8 text-[13px] text-urgent-text">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="pl-8 text-[13px] text-foreground-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
