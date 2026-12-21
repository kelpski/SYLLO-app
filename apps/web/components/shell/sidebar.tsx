"use client";

import { ChevronsLeft, ChevronsRight, Crown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeNavItem, NAV_ITEMS, type NavItem } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { cn } from "../ui/cn";
import { Logo } from "../ui/logo";
import type { ShellUser } from "./types";

const SECTIONS: { id: NavItem["section"]; key?: string }[] = [
  { id: "plan", key: "nav.sectionPlan" },
  { id: "study", key: "nav.sectionStudy" },
  { id: "insights", key: "nav.sectionInsights" },
  { id: "system" },
];

export function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  return (
    <nav aria-label={t("nav.main")} className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
      {SECTIONS.map((section) => (
        <div key={section.id} className="space-y-0.5">
          {section.key && !collapsed ? (
            <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-foreground-muted">{t(section.key)}</p>
          ) : null}
          {NAV_ITEMS.filter((i) => i.section === section.id).map((item) => {
            const isActive = active?.href === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                title={collapsed ? t(`nav.${item.key}`) : undefined}
                className={cn(
                  "group flex h-9 items-center gap-3 rounded-xl px-2.5 text-sm font-medium transition-colors",
                  collapsed && "justify-center px-0",
                  isActive ? "bg-primary-soft text-primary-text" : "text-foreground-secondary hover:bg-hover hover:text-foreground",
                )}
              >
                <Icon aria-hidden className={cn("h-[18px] w-[18px] shrink-0", isActive ? "text-primary-text" : "text-foreground-muted group-hover:text-foreground")} />
                {collapsed ? <span className="sr-only">{t(`nav.${item.key}`)}</span> : <span className="truncate">{t(`nav.${item.key}`)}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function SidebarProfile({ user, collapsed }: { user: ShellUser; collapsed: boolean }) {
  const t = useT();
  return (
    <div className="border-t border-border p-3">
      <Link
        href="/settings"
        className={cn("flex items-center gap-3 rounded-xl p-2 hover:bg-hover", collapsed && "justify-center p-1.5")}
        title={collapsed ? user.displayName : undefined}
      >
        <Avatar user={user} />
        {collapsed ? null : (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{user.displayName}</span>
            <span className="flex items-center gap-1 text-xs text-foreground-muted">
              <Crown aria-hidden className="h-3 w-3" />
              {user.plan === "pro" ? "Syllo Pro" : t("shell.planFree")}
            </span>
          </span>
        )}
      </Link>
    </div>
  );
}

export function Avatar({ user, size = "md" }: { user: ShellUser; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#635BFF] to-[#B8A5FF] font-semibold text-white",
        size === "sm" ? "h-7 w-7 text-xs" : "h-8 w-8 text-[13px]",
      )}
    >
      {user.initials}
    </span>
  );
}

export function DesktopSidebar({ user, collapsed, onToggle }: { user: ShellUser; collapsed: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-background-secondary/60 transition-[width] duration-200 lg:flex",
        collapsed ? "w-[72px]" : "w-[248px]",
      )}
    >
      <div className={cn("flex h-16 items-center px-4", collapsed ? "justify-center" : "justify-between")}>
        <Link href="/overview" aria-label="Syllo">
          <Logo collapsed={collapsed} />
        </Link>
        {collapsed ? null : (
          <button
            type="button"
            onClick={onToggle}
            aria-label={t("shell.collapseSidebar")}
            className="grid h-8 w-8 place-items-center rounded-lg text-foreground-muted hover:bg-hover hover:text-foreground"
          >
            <ChevronsLeft aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
      {collapsed ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={t("shell.expandSidebar")}
          className="mx-auto mb-2 grid h-8 w-8 place-items-center rounded-lg text-foreground-muted hover:bg-hover hover:text-foreground"
        >
          <ChevronsRight aria-hidden className="h-4 w-4" />
        </button>
      ) : null}
      <SidebarNav collapsed={collapsed} />
      <SidebarProfile user={user} collapsed={collapsed} />
    </aside>
  );
}
