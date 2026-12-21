"use client";

import Link from "next/link";
import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "../ui/cn";
import { useDismiss } from "./use-dismiss";

/** Minimal accessible popover. TODO(stage2): replace with @syllo/ui Popover/DropdownMenu (Radix). */
export function Popover({
  trigger,
  children,
  align = "end",
  className,
  label,
}: {
  trigger: (props: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  className?: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o), id })}
      {open ? (
        <div
          id={id}
          role="dialog"
          aria-label={label}
          className={cn(
            "absolute top-full z-50 mt-2 min-w-56 rounded-2xl border border-border bg-popover p-1.5 shadow-lg",
            align === "end" ? "right-0" : "left-0",
            className,
          )}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({
  children,
  icon,
  onSelect,
  href,
  className,
}: {
  children: ReactNode;
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
  className?: string;
}) {
  const cls = cn(
    "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-foreground hover:bg-hover focus-visible:bg-hover focus-visible:outline-none",
    className,
  );
  if (href) {
    return (
      <Link href={href} className={cls} onClick={onSelect}>
        {icon}
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={cls} onClick={onSelect}>
      {icon}
      {children}
    </button>
  );
}
