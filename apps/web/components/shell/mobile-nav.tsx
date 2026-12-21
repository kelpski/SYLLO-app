"use client";

import { MoreHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { activeNavItem, NAV_ITEMS } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { cn } from "../ui/cn";
import { Logo } from "../ui/logo";
import { SidebarNav, SidebarProfile } from "./sidebar";
import type { ShellUser } from "./types";

/** Slide-in navigation for viewports below 1024 px. */
export function NavDrawer({ open, onClose, user }: { open: boolean; onClose: () => void; user: ShellUser }) {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    panel.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <div className={cn("fixed inset-0 z-50 lg:hidden", open ? "" : "pointer-events-none")} aria-hidden={!open}>
      <div className={cn("absolute inset-0 bg-overlay transition-opacity", open ? "opacity-100" : "opacity-0")} onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("nav.main")}
        inert={!open}
        className={cn(
          "absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-background-secondary shadow-lg transition-transform duration-200 focus:outline-none",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between px-4">
          <Logo />
          <button
            type="button"
            onClick={onClose}
            aria-label={t("shell.closeMenu")}
            className="grid h-9 w-9 place-items-center rounded-lg text-foreground-muted hover:bg-hover hover:text-foreground"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <SidebarNav collapsed={false} onNavigate={onClose} />
        <SidebarProfile user={user} collapsed={false} />
      </div>
    </div>
  );
}

/** Bottom tab bar for phone-sized browsers. */
export function MobileTabBar({ onMore }: { onMore: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  const items = NAV_ITEMS.filter((i) => i.mobile);
  return (
    <nav
      aria-label={t("nav.main")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className="grid grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active?.href === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn("flex flex-col items-center gap-1 py-2 text-[11px] font-medium", isActive ? "text-primary-text" : "text-foreground-muted")}
              >
                <Icon aria-hidden className="h-5 w-5" />
                <span className="max-w-full truncate px-1">{t(`nav.${item.key}`)}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" onClick={onMore} className="flex w-full flex-col items-center gap-1 py-2 text-[11px] font-medium text-foreground-muted">
            <MoreHorizontal aria-hidden className="h-5 w-5" />
            {t("nav.more")}
          </button>
        </li>
      </ul>
    </nav>
  );
}
