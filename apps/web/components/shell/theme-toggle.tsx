"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { IconButton, SegmentedControl } from "@syllo/ui";
import type { ThemePreference } from "@syllo/types";
import { useT } from "@/lib/i18n/client";
import { useTheme } from "@/lib/theme-client";

export function ThemeSegmented({ initial, className }: { initial: ThemePreference; className?: string }) {
  const t = useT();
  const { preference, setTheme } = useTheme(initial);
  return (
    <SegmentedControl<ThemePreference>
      aria-label={t("shell.appearance")}
      size="sm"
      className={className}
      value={preference}
      onValueChange={setTheme}
      options={[
        { value: "system", label: t("shell.themeSystem"), icon: <Monitor /> },
        { value: "light", label: t("shell.themeLight"), icon: <Sun /> },
        { value: "dark", label: t("shell.themeDark"), icon: <Moon /> },
      ]}
    />
  );
}

export function ThemeCycleButton({ initial }: { initial: ThemePreference }) {
  const t = useT();
  const { preference, resolved, setTheme } = useTheme(initial);
  const order: ThemePreference[] = ["system", "light", "dark"];
  const next = order[(order.indexOf(preference) + 1) % order.length]!;
  const Icon = preference === "system" ? Monitor : resolved === "dark" ? Moon : Sun;
  const name = t(preference === "system" ? "shell.themeSystem" : preference === "light" ? "shell.themeLight" : "shell.themeDark");
  return (
    <IconButton label={`${t("shell.appearance")}: ${name}`} onClick={() => setTheme(next)}>
      <Icon />
    </IconButton>
  );
}
