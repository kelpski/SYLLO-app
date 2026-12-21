"use client";
import { Tabs as TabsPrimitive } from "radix-ui";
import { createContext, useContext, type ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn";

type TabsVariant = "pill" | "underline";
const VariantContext = createContext<TabsVariant>("pill");

export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root className={cn("flex flex-col gap-4", className)} {...props} />;
}

export function TabsList({
  className,
  variant = "pill",
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & { variant?: TabsVariant }) {
  return (
    <VariantContext.Provider value={variant}>
      <TabsPrimitive.List
        className={cn(
          "inline-flex items-center",
          variant === "pill" ? "gap-0.5 rounded-[12px] bg-background-secondary p-1" : "gap-5 border-b border-border",
          className,
        )}
        {...props}
      />
    </VariantContext.Provider>
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  const variant = useContext(VariantContext);
  return (
    <TabsPrimitive.Trigger
      data-syllo-focus-ring=""
      className={cn(
        "inline-flex items-center justify-center gap-1.5 text-small font-medium whitespace-nowrap text-foreground-secondary",
        "transition-[color,background-color,box-shadow] duration-150 hover:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
        variant === "pill"
          ? "h-8 rounded-[9px] px-3 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-card dark:data-[state=active]:bg-elevated"
          : "-mb-px h-10 border-b-2 border-transparent px-0.5 data-[state=active]:border-primary data-[state=active]:text-foreground",
        focusRing,
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("outline-none data-[state=active]:animate-fade-in", className)} {...props} />;
}
