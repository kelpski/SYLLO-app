"use client";

import { useCallback, useState, type ReactNode } from "react";
import type { ThemePreference } from "@syllo/types";
import { useT } from "@/lib/i18n/client";
import { CommandPalette } from "./command-palette";
import { MobileTabBar, NavDrawer } from "./mobile-nav";
import { DesktopSidebar } from "./sidebar";
import { Topbar } from "./topbar";
import type { ShellUser } from "./types";

export const SIDEBAR_COOKIE = "syllo-sidebar";

export function AppShell({
  user,
  theme,
  initialCollapsed,
  children,
}: {
  user: ShellUser;
  theme: ThemePreference;
  initialCollapsed: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Lax`;
      return next;
    });
  }, []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only z-[60] rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        {t("common.skipToContent")}
      </a>
      <DesktopSidebar user={user} collapsed={collapsed} onToggle={toggleSidebar} />
      <NavDrawer open={drawerOpen} onClose={closeDrawer} user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={user} theme={theme} onOpenPalette={() => setPaletteOpen(true)} onOpenDrawer={() => setDrawerOpen(true)} />
        <main id="main" tabIndex={-1} className="flex-1 px-4 pb-24 pt-6 focus:outline-none sm:px-6 md:pb-10 lg:px-10">
          {children}
        </main>
      </div>
      <MobileTabBar onMore={() => setDrawerOpen(true)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
