"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import type { ThemePreference } from "@syllo/types";
import { useT } from "@/lib/i18n/client";
import { useTheme } from "@/lib/theme-client";
import { cn } from "../ui/cn";

const OPTIONS: { value: ThemePreference; Icon: typeof Sun; key: string }[] = [
  { value: "system", Icon: Monitor, key: "shell.themeSystem" },
  { value: "light", Icon: Sun, key: "shell.themeLight" },
  { value: "dark", Icon: Moon, key: "shell.themeDark" },
];

/** Segmented system/light/dark control. */
export function ThemeSegmented({ initial, className }: { initial: ThemePreference; className?: string }) {
  const t = useT();
  const { preference, setTheme } = useTheme(initial);
  return (
    <div role="radiogroup" aria-label={t("shell.appearance")} className={cn("inline-flex rounded-xl border border-border bg-background-secondary p-0.5", className)}>
      {OPTIONS.map(({ value, Icon, key }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={preference === value}
          onClick={() => setTheme(value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-medium transition-colors",
            preference === value ? "bg-card text-foreground shadow-sm" : "text-foreground-muted hover:text-foreground",
          )}
        >
          <Icon aria-hidden className="h-3.5 w-3.5" />
          {t(key)}
        </button>
      ))}
    </div>
  );
}

/** Icon button that cycles system → light → dark. */
export function ThemeCycleButton({ initial }: { initial: ThemePreference }) {
  const t = useT();
  const { preference, resolved, setTheme } = useTheme(initial);
  const order: ThemePreference[] = ["system", "light", "dark"];
  const next = order[(order.indexOf(preference) + 1) % order.length]!;
  const Icon = preference === "system" ? Monitor : resolved === "dark" ? Moon : Sun;
  const current = OPTIONS.find((o) => o.value === preference)!;
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={`${t("shell.appearance")}: ${t(current.key)}`}
      title={`${t("shell.appearance")}: ${t(current.key)}`}
      className="grid h-9 w-9 place-items-center rounded-lg text-foreground-secondary hover:bg-hover hover:text-foreground"
    >
      <Icon aria-hidden className="h-[18px] w-[18px]" />
    </button>
  );
}
