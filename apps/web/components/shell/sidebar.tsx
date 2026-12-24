"use client";

import { ChevronsLeft, ChevronsRight, Crown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, cn, IconButton, Logo, Tooltip } from "@syllo/ui";
import { useAppSession } from "@/components/app-session";
import { activeNavItem, NAV_ITEMS, type NavItem } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";

const SECTIONS: { id: NavItem["section"]; key?: string }[] = [
  { id: "plan", key: "nav.sectionPlan" },
  { id: "study", key: "nav.sectionStudy" },
  { id: "insights", key: "nav.sectionInsights" },
  { id: "system" },
];

export function displayName(session: ReturnType<typeof useAppSession>): string {
  return session.profile.preferred_name ?? session.email?.split("@")[0] ?? "Zerrlo";
}

export function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  return (
    <nav aria-label={t("nav.main")} className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
      {SECTIONS.map((section) => (
        <div key={section.id} className="space-y-0.5">
          {section.key && !collapsed ? (
            <p className="px-2.5 pb-1 text-overline uppercase text-foreground-secondary">{t(section.key)}</p>
          ) : null}
          {NAV_ITEMS.filter((i) => i.section === section.id).map((item) => {
            const isActive = active?.href === item.href;
            const Icon = item.icon;
            const link = (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-small font-medium transition-colors",
                  collapsed && "justify-center px-0",
                  isActive ? "bg-primary-soft text-primary-text" : "text-foreground-secondary hover:bg-hover hover:text-foreground",
                )}
              >
                <Icon aria-hidden className={cn("size-[18px] shrink-0", isActive ? "text-primary-text" : "text-foreground-muted group-hover:text-foreground")} />
                {collapsed ? <span className="sr-only">{t(`nav.${item.key}`)}</span> : <span className="truncate">{t(`nav.${item.key}`)}</span>}
              </Link>
            );
            return collapsed ? (
              <Tooltip key={item.href} content={t(`nav.${item.key}`)} side="right">
                {link}
              </Tooltip>
            ) : (
              link
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function SidebarProfile({ collapsed, plan }: { collapsed: boolean; plan: "free" | "pro" }) {
  const t = useT();
  const session = useAppSession();
  const name = displayName(session);
  return (
    <div className="border-t border-border p-3">
      <Link href="/settings" className={cn("flex items-center gap-3 rounded-[12px] p-2 hover:bg-hover", collapsed && "justify-center p-1.5")}>
        <Avatar name={name} size="sm" />
        {collapsed ? (
          <span className="sr-only">{name}</span>
        ) : (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-small font-medium text-foreground">{name}</span>
            <span className="flex items-center gap-1 text-caption text-foreground-secondary">
              <Crown aria-hidden className="size-3" />
              {plan === "pro" ? t("subscription.plans.pro.name") : t("shell.planFree")}
              {session.profile.is_demo ? <span className="ml-1 rounded bg-warning-soft px-1 text-warning-text">Demo</span> : null}
            </span>
          </span>
        )}
      </Link>
    </div>
  );
}

export function DesktopSidebar({ collapsed, onToggle, plan }: { collapsed: boolean; onToggle: () => void; plan: "free" | "pro" }) {
  const t = useT();
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-background-secondary/60 transition-[width] duration-200 lg:flex",
        collapsed ? "w-[72px]" : "w-[248px]",
      )}
    >
      <div className={cn("flex h-16 items-center px-4", collapsed ? "justify-center" : "justify-between")}>
        <Link href="/overview" aria-label="Zerrlo">
          <Logo size={26} showWordmark={!collapsed} />
        </Link>
        {collapsed ? null : (
          <IconButton size="sm" label={t("shell.collapseSidebar")} onClick={onToggle}>
            <ChevronsLeft />
          </IconButton>
        )}
      </div>
      {collapsed ? (
        <IconButton size="sm" className="mx-auto mb-2" label={t("shell.expandSidebar")} onClick={onToggle}>
          <ChevronsRight />
        </IconButton>
      ) : null}
      <SidebarNav collapsed={collapsed} />
      <SidebarProfile collapsed={collapsed} plan={plan} />
    </aside>
  );
}
