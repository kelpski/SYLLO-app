"use client";

import { Check } from "lucide-react";
import { SUBJECT_COLOR_KEYS, type SubjectColorKey } from "@syllo/design-tokens";
import { cn } from "@syllo/ui";
import { SUBJECT_ICONS } from "@/lib/subjects/appearance";
import { useT } from "@/lib/i18n/client";

export function ColorPicker({ value, onChange, label }: { value: SubjectColorKey; onChange: (key: SubjectColorKey) => void; label: string }) {
  const t = useT();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {SUBJECT_COLOR_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={t(`subjectsPage.colors.${key}`)}
          onClick={() => onChange(key)}
          className={cn(
            "grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === key && "ring-2 ring-foreground",
          )}
          style={{ backgroundColor: `var(--color-subject-${key})`, color: `var(--color-subject-${key}-fg)` }}
        >
          {value === key ? <Check aria-hidden className="size-4" strokeWidth={3} /> : null}
        </button>
      ))}
    </div>
  );
}

export function IconPicker({ value, onChange, color, label }: { value: string; onChange: (name: string) => void; color: SubjectColorKey; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-8 gap-1.5 sm:grid-cols-10">
      {Object.entries(SUBJECT_ICONS).map(([name, Icon]) => {
        const selected = value === name;
        return (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={name}
            onClick={() => onChange(name)}
            className={cn(
              "grid size-9 place-items-center rounded-[10px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "border-transparent" : "border-border text-foreground-secondary hover:bg-hover",
            )}
            style={selected ? { backgroundColor: `var(--color-subject-${color}-soft)`, color: `var(--color-subject-${color}-text)` } : undefined}
          >
            <Icon aria-hidden className="size-[18px]" />
          </button>
        );
      })}
    </div>
  );
}

/** Coloured tile with the subject icon. */
export function SubjectBadgeIcon({ color, icon: IconName, size = "md" }: { color: SubjectColorKey; icon: string | null; size?: "sm" | "md" | "lg" }) {
  const Icon = SUBJECT_ICONS[IconName ?? ""] ?? SUBJECT_ICONS.Book!;
  const dim = size === "sm" ? "size-7 rounded-[8px] [&_svg]:size-4" : size === "lg" ? "size-12 rounded-[14px] [&_svg]:size-6" : "size-10 rounded-[12px] [&_svg]:size-5";
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center", dim)} style={{ backgroundColor: `var(--color-subject-${color}-soft)`, color: `var(--color-subject-${color}-text)` }}>
      <Icon />
    </span>
  );
}
