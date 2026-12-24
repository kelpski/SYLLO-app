"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ThemePreference } from "@syllo/types";
import { useAppSession } from "@/components/app-session";
import { useT } from "@/lib/i18n/client";
import { applyReducedMotion } from "@/lib/motion-pref";

// The ⌘K palette (cmdk + task search) loads on first open, not with every page.
const CommandPalette = dynamic(() => import("./command-palette").then((m) => m.CommandPalette), { ssr: false });
import { MobileTabBar, NavDrawer } from "./mobile-nav";
import { ConnectionBanner } from "./offline";
import { QuickAddProvider } from "./quick-add";
import { PriorityRefresher } from "./priority-refresher";
import { RealtimeSync } from "./realtime-sync";
import { DesktopSidebar } from "./sidebar";
import { Topbar } from "./topbar";

export const SIDEBAR_COOKIE = "syllo-sidebar";

export function AppShell({
  theme,
  initialCollapsed,
  plan,
  children,
}: {
  theme: ThemePreference;
  initialCollapsed: boolean;
  plan: "free" | "pro";
  children: ReactNode;
}) {
  const t = useT();
  const session = useAppSession();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpenState] = useState(false);
  const [paletteLoaded, setPaletteLoaded] = useState(false);
  const setPaletteOpen = useCallback((open: boolean) => {
    if (open) setPaletteLoaded(true);
    setPaletteOpenState(open);
  }, []);
  const togglePalette = useCallback(() => {
    setPaletteLoaded(true);
    setPaletteOpenState((o) => !o);
  }, []);
  // ⌘K / Ctrl+K (same as useCommandPaletteShortcut in @syllo/ui, inlined so cmdk stays lazy).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        togglePalette();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePalette]);

  // Keep <html data-reduced-motion> in sync with the saved preference.
  const reduced = session.preferences?.reduced_motion ?? false;
  useEffect(() => applyReducedMotion(reduced), [reduced]);

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Lax`;
      return next;
    });
  }, []);

  return (
    <QuickAddProvider>
      <div className="flex min-h-dvh">
        <a href="#main" className="sr-only z-[60] rounded-control bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          {t("common.skipToContent")}
        </a>
        <DesktopSidebar collapsed={collapsed} onToggle={toggleSidebar} plan={plan} />
        <NavDrawer open={drawerOpen} onOpenChange={setDrawerOpen} plan={plan} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar theme={theme} onOpenPalette={() => setPaletteOpen(true)} onOpenDrawer={() => setDrawerOpen(true)} />
          <ConnectionBanner />
          <main id="main" tabIndex={-1} className="flex-1 px-4 pb-24 pt-6 focus:outline-none sm:px-6 md:pb-10 lg:px-10">
            {children}
          </main>
        </div>
        <MobileTabBar onMore={() => setDrawerOpen(true)} />
        {paletteLoaded ? <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} /> : null}
        <RealtimeSync userId={session.userId} />
        <PriorityRefresher />
      </div>
    </QuickAddProvider>
  );
}
