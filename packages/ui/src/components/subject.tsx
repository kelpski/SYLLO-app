import { isSubjectColorKey, subjectColorFor, type SubjectColorKey } from "@syllo/design-tokens";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cn } from "../lib/cn";

/** Resolve a stored colour key (or derive a deterministic default from the subject name). */
export function resolveSubjectColor(name: string, color?: string | null): SubjectColorKey {
  return isSubjectColorKey(color) ? color : subjectColorFor(name);
}

/** CSS variables for a subject colour, handy for custom elements (calendar blocks…). */
export function subjectColorStyle(color: SubjectColorKey): CSSProperties {
  return {
    "--subject": `var(--color-subject-${color})`,
    "--subject-fg": `var(--color-subject-${color}-fg)`,
    "--subject-soft": `var(--color-subject-${color}-soft)`,
    "--subject-text": `var(--color-subject-${color}-text)`,
    "--subject-border": `var(--color-subject-${color}-border)`,
  } as CSSProperties;
}

export interface SubjectDotProps extends Omit<ComponentProps<"span">, "color"> {
  name?: string;
  color?: SubjectColorKey | string | null;
  size?: "xs" | "sm" | "md";
  /** If set, the dot is exposed to assistive tech with this label; otherwise decorative. */
  label?: string;
}

export function SubjectDot({ name = "", color, size = "sm", label, className, style, ...props }: SubjectDotProps) {
  const key = resolveSubjectColor(name, color);
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("inline-block shrink-0 rounded-full", { xs: "size-1.5", sm: "size-2", md: "size-2.5" }[size], className)}
      style={{ backgroundColor: `var(--color-subject-${key})`, ...style }}
      {...props}
    />
  );
}

export interface SubjectChipProps extends Omit<ComponentProps<"span">, "color"> {
  name: string;
  color?: SubjectColorKey | string | null;
  icon?: ReactNode;
  size?: "sm" | "md";
  variant?: "soft" | "solid" | "outline";
}

export function SubjectChip({ name, color, icon, size = "sm", variant = "soft", className, style, ...props }: SubjectChipProps) {
  const key = resolveSubjectColor(name, color);
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full font-medium whitespace-nowrap [&_svg]:shrink-0",
        size === "sm" ? "h-6 px-2.5 text-caption [&_svg]:size-3.5" : "h-7 px-3 text-small [&_svg]:size-4",
        variant === "soft" && "bg-(--subject-soft) text-(--subject-text)",
        variant === "solid" && "bg-(--subject) text-(--subject-fg)",
        variant === "outline" && "border border-(--subject-border) text-(--subject-text)",
        className,
      )}
      style={{ ...subjectColorStyle(key), ...style }}
      {...props}
    >
      {icon ?? (variant !== "solid" && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--subject)" />)}
      <span className="truncate">{name}</span>
    </span>
  );
}
