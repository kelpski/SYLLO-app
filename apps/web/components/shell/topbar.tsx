"use client";

import { Bell, CalendarPlus, ChevronRight, ClipboardPlus, LogOut, Menu, Plus, Search, Settings, Timer } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useSyncExternalStore } from "react";
import {
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@syllo/ui";
import type { ThemePreference } from "@syllo/types";
import { useAppSession } from "@/components/app-session";
import { activeNavItem } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { useQuickAdd } from "./quick-add";
import { displayName } from "./sidebar";
import { ThemeCycleButton, ThemeSegmented } from "./theme-toggle";

export function Topbar({ theme, onOpenPalette, onOpenDrawer }: { theme: ThemePreference; onOpenPalette: () => void; onOpenDrawer: () => void }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const session = useAppSession();
  const quickAdd = useQuickAdd();
  const active = activeNavItem(pathname);
  const signOut = useRef<HTMLFormElement>(null);
  const name = displayName(session);
  const isMac = useSyncExternalStore(
    () => () => {},
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => false,
  );

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6">
      <IconButton className="lg:hidden" label={t("shell.openMenu")} onClick={onOpenDrawer}>
        <Menu />
      </IconButton>

      <nav aria-label={t("shell.breadcrumb")} className="hidden min-w-0 items-center gap-1.5 text-small md:flex">
        <Link href="/overview" className="text-foreground-muted hover:text-foreground">
          {t("shell.home")}
        </Link>
        {active ? (
          <>
            <ChevronRight aria-hidden className="size-3.5 text-foreground-disabled" />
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
          className="flex h-10 w-full max-w-md items-center gap-2.5 rounded-control border border-border bg-card px-3 text-small text-foreground-muted shadow-xs transition-colors hover:border-border-strong"
        >
          <Search aria-hidden className="size-4" />
          <span className="flex-1 truncate text-left">{t("shell.search")}</span>
          <Kbd className="hidden sm:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</Kbd>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <div className="hidden sm:block">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" leadingIcon={<Plus />}>
                {t("shell.quickAdd")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => quickAdd.open()}>
                <ClipboardPlus /> {t("shell.quickAddAssignment")}
                <Kbd className="ml-auto">N</Kbd>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => router.push("/calendar?new=event")}>
                <CalendarPlus /> {t("shell.quickAddEvent")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => router.push("/focus")}>
                <Timer /> {t("shell.quickAddStudy")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <IconButton className="sm:hidden" label={t("shell.quickAddAssignment")} onClick={() => quickAdd.open()}>
          <Plus />
        </IconButton>

        {/* TODO(stage2B): notifications from @syllo/notifications (the table is server-written). */}
        <Popover>
          <PopoverTrigger asChild>
            <IconButton label={t("shell.notifications")}>
              <Bell />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <p className="border-b border-border px-4 py-3 text-small font-semibold">{t("shell.notifications")}</p>
            <p className="px-4 py-8 text-center text-small text-foreground-muted">{t("shell.notificationsEmpty")}</p>
          </PopoverContent>
        </Popover>

        <ThemeCycleButton initial={theme} />

        <form ref={signOut} action="/auth/sign-out" method="post" className="hidden" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t("common.a11y.userMenu")} className="ml-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Avatar name={name} size="sm" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel className="font-normal">
              <span className="block truncate text-small font-medium text-foreground">{name}</span>
              {session.email ? <span className="block truncate text-caption text-foreground-muted">{session.email}</span> : null}
            </DropdownMenuLabel>
            <div className="px-2 pb-2">
              <p className="mb-1.5 text-caption text-foreground-muted">{t("shell.appearance")}</p>
              <ThemeSegmented initial={theme} />
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push("/settings")}>
              <Settings /> {t("shell.settings")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => signOut.current?.requestSubmit()}>
              <LogOut /> {t("shell.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
