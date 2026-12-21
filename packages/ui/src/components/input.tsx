import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export const inputBase = [
  "w-full min-w-0 rounded-control border border-input bg-card text-body text-foreground shadow-xs",
  "placeholder:text-foreground-disabled",
  "transition-[border-color,box-shadow] duration-150 ease-standard",
  "hover:border-border-strong",
  "outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25",
  "aria-invalid:border-urgent aria-invalid:focus-visible:ring-urgent/25",
  "disabled:cursor-not-allowed disabled:opacity-50",
].join(" ");

export interface InputProps extends ComponentProps<"input"> {
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
}

export function Input({ className, leadingIcon, trailing, type = "text", ...props }: InputProps) {
  if (!leadingIcon && !trailing) {
    return <input type={type} data-syllo-focus-ring="" className={cn(inputBase, "h-10 px-3", className)} {...props} />;
  }
  return (
    <div className="relative flex items-center">
      {leadingIcon && (
        <span className="pointer-events-none absolute left-3 flex text-foreground-muted [&_svg]:size-4" aria-hidden>
          {leadingIcon}
        </span>
      )}
      <input
        type={type}
        data-syllo-focus-ring=""
        className={cn(inputBase, "h-10 px-3", leadingIcon && "pl-9", trailing && "pr-10", className)}
        {...props}
      />
      {trailing && <span className="absolute right-1.5 flex items-center">{trailing}</span>}
    </div>
  );
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      rows={rows}
      data-syllo-focus-ring=""
      className={cn(inputBase, "field-sizing-content min-h-20 resize-y px-3 py-2.5 leading-relaxed", className)}
      {...props}
    />
  );
}
