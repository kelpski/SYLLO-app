import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "./cn";

export const inputClasses =
  "h-11 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] text-foreground placeholder:text-foreground-disabled shadow-sm transition-[border-color,box-shadow] duration-150 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 aria-[invalid=true]:border-urgent aria-[invalid=true]:focus:ring-urgent/15 disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={cn(inputClasses, className)} {...props} />;
});
