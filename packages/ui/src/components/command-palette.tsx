"use client";
import { Command } from "cmdk";
import { Search } from "lucide-react";
import { Dialog as DialogPrimitive, VisuallyHidden } from "radix-ui";
import { useEffect, type ComponentProps, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { DialogOverlay } from "./dialog";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible title of the palette (visually hidden), e.g. t("common.a11y.commandPalette"). */
  label: string;
  children: ReactNode;
  /** Pass through to cmdk (e.g. custom filter). */
  filter?: ComponentProps<typeof Command>["filter"];
  shouldFilter?: boolean;
}

/** ⌘K command palette built on cmdk inside an accessible dialog. */
export function CommandPalette({ open, onOpenChange, label, children, filter, shouldFilter }: CommandPaletteProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "fixed top-[15vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden",
            "rounded-2xl border border-border bg-popover text-foreground shadow-popover outline-none",
            "data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out",
          )}
        >
          <VisuallyHidden.Root>
            <DialogPrimitive.Title>{label}</DialogPrimitive.Title>
          </VisuallyHidden.Root>
          <Command label={label} filter={filter} shouldFilter={shouldFilter} loop className="flex flex-col">
            {children}
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandInput({ className, ...props }: ComponentProps<typeof Command.Input>) {
  return (
    <div className="flex items-center gap-2.5 border-b border-border px-4">
      <Search className="size-[18px] shrink-0 text-foreground-muted" aria-hidden />
      <Command.Input
        className={cn("h-13 w-full bg-transparent text-body-lg outline-none placeholder:text-foreground-disabled", className)}
        {...props}
      />
    </div>
  );
}

export function CommandList({ className, ...props }: ComponentProps<typeof Command.List>) {
  return <Command.List className={cn("max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain p-2", className)} {...props} />;
}

export function CommandEmpty({ className, ...props }: ComponentProps<typeof Command.Empty>) {
  return <Command.Empty className={cn("py-10 text-center text-body text-foreground-secondary", className)} {...props} />;
}

export function CommandGroup({ className, ...props }: ComponentProps<typeof Command.Group>) {
  return (
    <Command.Group
      className={cn(
        "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1.5",
        "[&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-foreground-muted",
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({ className, ...props }: ComponentProps<typeof Command.Item>) {
  return (
    <Command.Item
      className={cn(
        "flex cursor-default items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-body outline-none select-none",
        "data-[selected=true]:bg-hover data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
        "[&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-foreground-muted",
        className,
      )}
      {...props}
    />
  );
}

export function CommandSeparator({ className, ...props }: ComponentProps<typeof Command.Separator>) {
  return <Command.Separator className={cn("-mx-2 my-1 h-px bg-border", className)} {...props} />;
}

export function CommandShortcut({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn("ml-auto text-caption tracking-wide text-foreground-muted", className)} {...props} />;
}

/** Toggle the palette with ⌘K / Ctrl+K. */
export function useCommandPaletteShortcut(onToggle: () => void, key = "k") {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === key && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onToggle();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onToggle, key]);
}
