"use client";

import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn, Logo, Sheet, SheetContent, SheetTitle } from "@syllo/ui";
import { activeNavItem, NAV_ITEMS } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { SidebarNav, SidebarProfile } from "./sidebar";

/** Slide-in navigation below 1024 px. */
export function NavDrawer({ open, onOpenChange, plan }: { open: boolean; onOpenChange: (o: boolean) => void; plan: "free" | "pro" }) {
  const t = useT();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" closeLabel={t("shell.closeMenu")} className="flex w-[280px] max-w-[85vw] flex-col p-0">
        <SheetTitle className="sr-only">{t("nav.main")}</SheetTitle>
        <div className="flex h-16 items-center px-4">
          <Logo size={26} />
        </div>
        <SidebarNav collapsed={false} onNavigate={() => onOpenChange(false)} />
        <SidebarProfile collapsed={false} plan={plan} />
      </SheetContent>
    </Sheet>
  );
}

/** Bottom tab bar for phone-sized browsers. */
export function MobileTabBar({ onMore }: { onMore: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  return (
    <nav
      aria-label={t("nav.main")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.filter((i) => i.mobile).map((item) => {
          const Icon = item.icon;
          const isActive = active?.href === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn("flex flex-col items-center gap-1 py-2 text-[11px] font-medium", isActive ? "text-primary-text" : "text-foreground-muted")}
              >
                <Icon aria-hidden className="size-5" />
                <span className="max-w-full truncate px-1">{t(`nav.${item.key}`)}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={onMore} className="flex w-full flex-col items-center gap-1 py-2 text-[11px] font-medium text-foreground-muted">
            <MoreHorizontal aria-hidden className="size-5" />
            {t("nav.more")}
          </button>
        </li>
      </ul>
    </nav>
  );
}
