"use client";
import { GripVertical } from "lucide-react";
import type { ComponentProps } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { cn } from "../lib/cn";

/** Resizable layout (e.g. task list | task details). Wraps react-resizable-panels v4. */
export function ResizablePanelGroup({ className, ...props }: ComponentProps<typeof Group>) {
  return <Group className={cn("flex h-full w-full aria-[orientation=vertical]:flex-col", className)} {...props} />;
}

export const ResizablePanel = Panel;

export interface ResizableHandleProps extends ComponentProps<typeof Separator> {
  withHandle?: boolean;
  /** Accessible label, e.g. t("common.a11y.resizePanel"). */
  "aria-label"?: string;
}

export function ResizableHandle({ withHandle, className, ...props }: ResizableHandleProps) {
  return (
    <Separator
      className={cn(
        "relative flex w-px items-center justify-center bg-border transition-colors outline-none",
        "after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2",
        "hover:bg-primary/40 focus-visible:bg-ring data-[separator=active]:bg-primary",
        "aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full",
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-6 w-3 items-center justify-center rounded-[4px] border border-border bg-card shadow-xs">
          <GripVertical className="size-2.5 text-foreground-muted" aria-hidden />
        </div>
      )}
    </Separator>
  );
}
