export const menuContentClass = [
  "z-50 min-w-48 overflow-hidden rounded-[14px] border border-border bg-popover p-1 text-foreground shadow-popover",
  "data-[state=open]:animate-scale-in data-[state=closed]:animate-scale-out",
].join(" ");

export const menuItemClass = [
  "relative flex cursor-default items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-body outline-none select-none",
  "data-[highlighted]:bg-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-foreground-muted",
].join(" ");

export const menuDestructiveClass =
  "text-urgent-text data-[highlighted]:bg-urgent-soft [&_svg]:text-urgent-text";

export const menuLabelClass = "px-2.5 py-1.5 text-caption font-medium text-foreground-muted";
export const menuSeparatorClass = "-mx-1 my-1 h-px bg-border";
export const menuShortcutClass = "ml-auto text-caption tracking-wide text-foreground-muted";
