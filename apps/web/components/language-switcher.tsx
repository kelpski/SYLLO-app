"use client";

import { Languages } from "lucide-react";
import { useTransition } from "react";
import { setLocaleAction } from "@/lib/i18n/actions";
import { LOCALES } from "@/lib/i18n/core";
import { useLocale, useT } from "@/lib/i18n/client";
import { cn } from "@syllo/ui";

export function LanguageSwitcher({ className }: { className?: string }) {
  const t = useT();
  const locale = useLocale();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label={t("common.language")} className={cn("inline-flex items-center gap-1 text-sm", className)}>
      <Languages aria-hidden className="mr-1 h-4 w-4 text-foreground-muted" />
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          disabled={pending}
          aria-pressed={l === locale}
          onClick={() => start(() => setLocaleAction(l))}
          className={cn(
            "rounded-md px-2 py-1 transition-colors",
            l === locale ? "bg-hover font-medium text-foreground" : "text-foreground-muted hover:text-foreground",
          )}
        >
          {t(`common.languages.${l}`)}
        </button>
      ))}
    </div>
  );
}
