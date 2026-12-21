"use client";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn";
import { DialogOverlay } from "./dialog";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

const sheetVariants = cva(
  "fixed z-50 flex flex-col gap-4 border-border bg-popover text-foreground shadow-popover outline-none data-[state=closed]:animate-fade-out",
  {
    variants: {
      side: {
        right: "inset-y-0 right-0 h-full w-full max-w-md border-l data-[state=open]:animate-slide-in-right sm:rounded-l-2xl",
        left: "inset-y-0 left-0 h-full w-full max-w-md border-r data-[state=open]:animate-slide-in-left sm:rounded-r-2xl",
        bottom: "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl border-t data-[state=open]:animate-slide-in-bottom",
        top: "inset-x-0 top-0 max-h-[90dvh] rounded-b-2xl border-b data-[state=open]:animate-slide-in-top",
      },
    },
    defaultVariants: { side: "right" },
  },
);

export interface SheetContentProps extends ComponentProps<typeof DialogPrimitive.Content>, VariantProps<typeof sheetVariants> {
  closeLabel?: string;
  /** Show a grab handle (bottom sheets). */
  handle?: boolean;
}

/** Side panel / drawer. Use side="bottom" for mobile-style drawers. */
export function SheetContent({ side, className, children, closeLabel, handle, ...props }: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content className={cn(sheetVariants({ side }), "p-6", className)} {...props}>
        {handle && <div aria-hidden className="mx-auto -mt-2 mb-1 h-1.5 w-10 shrink-0 rounded-full bg-border-strong" />}
        {children}
        {closeLabel && (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            data-syllo-focus-ring=""
            className={cn(
              "absolute top-4 right-4 grid size-8 place-items-center rounded-[10px] text-foreground-muted transition-colors hover:bg-hover hover:text-foreground",
              focusRing,
            )}
          >
            <X className="size-4" aria-hidden />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 pr-8", className)} {...props} />;
}

export function SheetFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mt-auto flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

export function SheetTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("text-h3", className)} {...props} />;
}

export function SheetDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("text-body text-foreground-secondary", className)} {...props} />;
}
