import { cn } from "../lib/cn";

export interface SpinnerProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
  /** Accessible label. When omitted the spinner is decorative (aria-hidden). */
  label?: string;
}

export function Spinner({ size = 16, label, className, ...props }: SpinnerProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("animate-spin", className)}
      {...props}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
