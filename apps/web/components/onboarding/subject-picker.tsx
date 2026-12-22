"use client";

import { createSubject, softDeleteSubject } from "@syllo/database";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { Button, Input, Skeleton, cn, useToast } from "@syllo/ui";
import { SubjectBadgeIcon } from "@/components/subjects/appearance-pickers";
import { errorKey, useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { defaultAppearance, hexToColorKey, LV_DEFAULT_SUBJECTS, normalizeIconName } from "@/lib/subjects/appearance";

/** Toggle Latvian default subjects (or add custom ones); every change is saved immediately. */
export function SubjectPicker() {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const subjects = useSubjects();
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const existing = subjects.data ?? [];
  const byName = new Map(existing.map((s) => [s.name.toLocaleLowerCase("lv"), s]));
  const names = [...LV_DEFAULT_SUBJECTS, ...existing.map((s) => s.name).filter((n) => !(LV_DEFAULT_SUBJECTS as readonly string[]).includes(n))];

  const toggle = async (name: string) => {
    setBusy(name);
    try {
      const found = byName.get(name.toLocaleLowerCase("lv"));
      if (found) await softDeleteSubject(db, found.id);
      else {
        const look = defaultAppearance(name);
        await createSubject(db, { name: name.trim().slice(0, 80), color: look.color, icon: look.icon, sort_order: existing.length });
      }
      await invalidate("subjects");
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
    } finally {
      setBusy(null);
    }
  };

  if (subjects.isPending) return <Skeleton className="h-40" />;

  return (
    <div className="space-y-4">
      <p className="text-small text-foreground-secondary" aria-live="polite">
        {t("onboarding.steps.subjects.selectedCount", { count: existing.length })}
      </p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {names.map((name) => {
          const s = byName.get(name.toLocaleLowerCase("lv"));
          const look = s ? { color: hexToColorKey(s.color, s.name), icon: normalizeIconName(s.icon) } : { color: hexToColorKey(defaultAppearance(name).color), icon: defaultAppearance(name).icon };
          return (
            <li key={name}>
              <button
                type="button"
                aria-pressed={Boolean(s)}
                disabled={busy === name}
                onClick={() => void toggle(name)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-[14px] border p-2.5 text-left text-small font-medium transition-all",
                  s ? "border-primary/50 bg-primary-soft shadow-xs" : "border-border bg-card hover:border-border-strong hover:bg-hover",
                )}
              >
                <SubjectBadgeIcon color={look.color} icon={look.icon} size="sm" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {s ? <Check aria-hidden className="size-4 text-primary-text" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = custom.trim();
          if (!name || byName.has(name.toLocaleLowerCase("lv"))) return;
          setCustom("");
          void toggle(name);
        }}
      >
        <Input value={custom} maxLength={80} placeholder={t("onboarding.steps.subjects.customPlaceholder")} aria-label={t("onboarding.steps.subjects.addCustom")} onChange={(e) => setCustom(e.target.value)} />
        <Button type="submit" variant="secondary" leadingIcon={<Plus />} disabled={!custom.trim()}>
          {t("onboarding.steps.subjects.addCustom")}
        </Button>
      </form>
      <p className="text-caption text-foreground-muted">{t("onboardingWeb.subjectsEditLater")}</p>
    </div>
  );
}
