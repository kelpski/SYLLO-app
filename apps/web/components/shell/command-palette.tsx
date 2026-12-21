"use client";

import { Command } from "cmdk";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { NAV_ITEMS } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { applyTheme } from "@/lib/theme-client";

const itemCls =
  "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-foreground-secondary data-[selected=true]:bg-hover data-[selected=true]:text-foreground";
const groupCls =
  "px-1 py-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-foreground-muted";

/**
 * ⌘K / Ctrl+K palette: navigation + a few real actions.
 * TODO(stage2): add search over assignments, subjects and events via @syllo/database.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const signOutForm = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <>
      <form ref={signOutForm} action="/auth/sign-out" method="post" className="hidden" />
      <Command.Dialog
        open={open}
        onOpenChange={onOpenChange}
        label={t("palette.title")}
        overlayClassName="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px]"
        contentClassName="fixed left-1/2 top-[14vh] z-50 w-[min(640px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover shadow-lg"
      >
        <Command.Input
          placeholder={t("palette.placeholder")}
          className="h-14 w-full border-b border-border bg-transparent px-5 text-[15px] text-foreground placeholder:text-foreground-disabled focus:outline-none"
        />
        <Command.List className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
          <Command.Empty className="px-4 py-10 text-center text-sm text-foreground-muted">{t("palette.empty")}</Command.Empty>
          <Command.Group heading={t("palette.groupNavigate")} className={groupCls}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Command.Item
                  key={item.href}
                  value={`${t(`nav.${item.key}`)} ${item.href}`}
                  keywords={item.keywords ?? []}
                  onSelect={() => run(() => router.push(item.href))}
                  className={itemCls}
                >
                  <Icon aria-hidden className="h-4 w-4 text-foreground-muted" />
                  {t(`nav.${item.key}`)}
                </Command.Item>
              );
            })}
          </Command.Group>
          <Command.Group heading={t("palette.groupActions")} className={groupCls}>
            <Command.Item value={`${t("palette.toggleTheme")} ${t("shell.themeLight")}`} onSelect={() => run(() => applyTheme("light"))} className={itemCls}>
              <Sun aria-hidden className="h-4 w-4 text-foreground-muted" />
              {t("palette.toggleTheme")}: {t("shell.themeLight")}
            </Command.Item>
            <Command.Item value={`${t("palette.toggleTheme")} ${t("shell.themeDark")}`} onSelect={() => run(() => applyTheme("dark"))} className={itemCls}>
              <Moon aria-hidden className="h-4 w-4 text-foreground-muted" />
              {t("palette.toggleTheme")}: {t("shell.themeDark")}
            </Command.Item>
            <Command.Item value={`${t("palette.toggleTheme")} ${t("shell.themeSystem")}`} onSelect={() => run(() => applyTheme("system"))} className={itemCls}>
              <Monitor aria-hidden className="h-4 w-4 text-foreground-muted" />
              {t("palette.toggleTheme")}: {t("shell.themeSystem")}
            </Command.Item>
            <Command.Item value={t("palette.signOut")} onSelect={() => run(() => signOutForm.current?.requestSubmit())} className={itemCls}>
              <LogOut aria-hidden className="h-4 w-4 text-foreground-muted" />
              {t("palette.signOut")}
            </Command.Item>
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </>
  );
}
