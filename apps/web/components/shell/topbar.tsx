"use client";

import {
  Bell,
  CalendarPlus,
  ChevronRight,
  ClipboardList,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import type { ThemePreference } from "@syllo/types";
import { activeNavItem } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { buttonClasses } from "../ui/button";
import { cn } from "../ui/cn";
import { MenuItem, Popover } from "./popover";
import { Avatar } from "./sidebar";
import { ThemeCycleButton, ThemeSegmented } from "./theme-toggle";
import type { ShellUser } from "./types";

const iconBtn =
  "grid h-9 w-9 place-items-center rounded-lg text-foreground-secondary hover:bg-hover hover:text-foreground";

export function Topbar({
  user,
  theme,
  onOpenPalette,
  onOpenDrawer,
}: {
  user: ShellUser;
  theme: ThemePreference;
  onOpenPalette: () => void;
  onOpenDrawer: () => void;
}) {
  const t = useT();
  const pathname = usePathname();
  const active = activeNavItem(pathname);
  const isMac = useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => false,
  );

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label={t("shell.openMenu")}
        className={cn(iconBtn, "lg:hidden")}
      >
        <Menu aria-hidden className="h-5 w-5" />
      </button>

      <nav
        aria-label={t("shell.breadcrumb")}
        className="hidden min-w-0 items-center gap-1.5 text-sm md:flex"
      >
        <Link href="/overview" className="text-foreground-muted hover:text-foreground">
          {t("shell.home")}
        </Link>
        {active ? (
          <>
            <ChevronRight aria-hidden className="h-3.5 w-3.5 text-foreground-disabled" />
            <span aria-current="page" className="truncate font-medium text-foreground">
              {t(`nav.${active.key}`)}
            </span>
          </>
        ) : null}
      </nav>

      <div className="flex min-w-0 flex-1 justify-center">
        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-10 w-full max-w-md items-center gap-2.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground-muted shadow-sm transition-colors hover:border-border-strong"
        >
          <Search aria-hidden className="h-4 w-4" />
          <span className="flex-1 truncate text-left">{t("shell.search")}</span>
          <kbd className="hidden rounded-md border border-border bg-background-secondary px-1.5 py-0.5 font-sans text-[11px] text-foreground-muted sm:inline">
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {/* TODO(stage2): open the real quick-add sheet (assignment / event / study session forms). */}
        <div className="hidden sm:block">
          <Popover
            label={t("shell.quickAdd")}
            trigger={({ open, toggle, id }) => (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                aria-controls={id}
                className={buttonClasses("primary", "sm")}
              >
                <Plus aria-hidden className="h-4 w-4" />
                {t("shell.quickAdd")}
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  href="/assignments"
                  onSelect={close}
                  icon={<ClipboardList aria-hidden className="h-4 w-4 text-foreground-muted" />}
                >
                  {t("shell.quickAddAssignment")}
                </MenuItem>
                <MenuItem
                  href="/calendar"
                  onSelect={close}
                  icon={<CalendarPlus aria-hidden className="h-4 w-4 text-foreground-muted" />}
                >
                  {t("shell.quickAddEvent")}
                </MenuItem>
                <MenuItem
                  href="/focus"
                  onSelect={close}
                  icon={<Timer aria-hidden className="h-4 w-4 text-foreground-muted" />}
                >
                  {t("shell.quickAddStudy")}
                </MenuItem>
              </>
            )}
          </Popover>
        </div>

        {/* TODO(stage2): list notifications from @syllo/notifications / database. */}
        <Popover
          label={t("shell.notifications")}
          className="w-80 p-0"
          trigger={({ open, toggle, id }) => (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-controls={id}
              aria-label={t("shell.notifications")}
              className={iconBtn}
            >
              <Bell aria-hidden className="h-[18px] w-[18px]" />
            </button>
          )}
        >
          {() => (
            <div>
              <p className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">
                {t("shell.notifications")}
              </p>
              <p className="px-4 py-8 text-center text-sm text-foreground-muted">
                {t("shell.notificationsEmpty")}
              </p>
            </div>
          )}
        </Popover>

        <ThemeCycleButton initial={theme} />

        <Popover
          label={t("shell.account")}
          className="w-72"
          trigger={({ open, toggle, id }) => (
            <button
              type="button"
              onClick={toggle}
              aria-expanded={open}
              aria-controls={id}
              aria-label={t("shell.account")}
              className="ml-1 rounded-full focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Avatar user={user} />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="px-2.5 pb-2 pt-1.5">
                <p className="truncate text-sm font-medium text-foreground">{user.displayName}</p>
                {user.email ? (
                  <p className="truncate text-xs text-foreground-muted">{user.email}</p>
                ) : null}
              </div>
              <div className="px-2.5 pb-2">
                <p className="mb-1.5 text-xs font-medium text-foreground-muted">
                  {t("shell.appearance")}
                </p>
                <ThemeSegmented initial={theme} />
              </div>
              <div className="my-1 h-px bg-border" />
              <MenuItem
                href="/settings"
                onSelect={close}
                icon={<Settings aria-hidden className="h-4 w-4 text-foreground-muted" />}
              >
                {t("shell.settings")}
              </MenuItem>
              <form action="/auth/sign-out" method="post">
                <button
                  type="submit"
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-foreground hover:bg-hover"
                >
                  <LogOut aria-hidden className="h-4 w-4 text-foreground-muted" />
                  {t("shell.signOut")}
                </button>
              </form>
            </>
          )}
        </Popover>
      </div>
    </header>
  );
}
