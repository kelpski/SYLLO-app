"use client";

import { CalendarPlus, ClipboardPlus, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPalette as PaletteDialog,
  CommandShortcut,
  SubjectDot,
  useCommandPaletteShortcut,
} from "@syllo/ui";
import { useSubjects, useTasks } from "@/lib/data/queries";
import { NAV_ITEMS } from "@/lib/nav";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { applyTheme } from "@/lib/theme-client";
import { useQuickAdd } from "./quick-add";

/** ⌘K palette: navigation, actions, and search over the student's assignments and subjects. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const quickAdd = useQuickAdd();
  const signOutForm = useRef<HTMLFormElement>(null);
  useCommandPaletteShortcut(() => onOpenChange(!open));
  const tasks = useTasks("all", { enabled: open });
  const subjects = useSubjects();

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <>
      <form ref={signOutForm} action="/auth/sign-out" method="post" className="hidden" />
      <PaletteDialog open={open} onOpenChange={onOpenChange} label={t("palette.title")}>
        <CommandInput placeholder={t("palette.placeholder")} />
        <CommandList>
          <CommandEmpty>{t("palette.empty")}</CommandEmpty>
          <CommandGroup heading={t("palette.groupActions")}>
            <CommandItem value={t("shellWeb.newAssignment")} onSelect={() => run(() => quickAdd.open())}>
              <ClipboardPlus />
              {t("shellWeb.newAssignment")}
              <CommandShortcut>N</CommandShortcut>
            </CommandItem>
            <CommandItem value={t("shellWeb.newEvent")} onSelect={() => run(() => router.push("/calendar?new=event"))}>
              <CalendarPlus />
              {t("shellWeb.newEvent")}
            </CommandItem>
            {(["light", "dark", "system"] as const).map((mode) => {
              const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
              const label = `${t("palette.toggleTheme")}: ${t(mode === "light" ? "shell.themeLight" : mode === "dark" ? "shell.themeDark" : "shell.themeSystem")}`;
              return (
                <CommandItem key={mode} value={label} onSelect={() => run(() => applyTheme(mode))}>
                  <Icon />
                  {label}
                </CommandItem>
              );
            })}
            <CommandItem value={t("palette.signOut")} onSelect={() => run(() => signOutForm.current?.requestSubmit())}>
              <LogOut />
              {t("palette.signOut")}
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading={t("palette.groupNavigate")}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem key={item.href} value={`${t(`nav.${item.key}`)} ${item.href}`} keywords={item.keywords ?? []} onSelect={() => run(() => router.push(item.href))}>
                  <Icon />
                  {t(`nav.${item.key}`)}
                </CommandItem>
              );
            })}
          </CommandGroup>
          {(subjects.data ?? []).length > 0 ? (
            <CommandGroup heading={t("nav.subjects")}>
              {subjects.data!.map((s) => (
                <CommandItem key={s.id} value={`subject ${s.name} ${s.id}`} onSelect={() => run(() => router.push(`/assignments?subject=${s.id}`))}>
                  <SubjectDot color={hexToColorKey(s.color, s.name)} />
                  {s.name}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {(tasks.data ?? []).length > 0 ? (
            <CommandGroup heading={t("nav.assignments")}>
              {tasks.data!.slice(0, 50).map((task) => (
                <CommandItem key={task.id} value={`task ${task.title} ${task.id}`} onSelect={() => run(() => router.push(`/assignments/${task.id}`))}>
                  <ClipboardPlus />
                  <span className="truncate">{task.title}</span>
                  {task.due_date ? <CommandShortcut>{task.due_date}</CommandShortcut> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </PaletteDialog>
    </>
  );
}
