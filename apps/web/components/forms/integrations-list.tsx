"use client";

import { CalendarSync, ClipboardPaste, FileText, FileUp, GraduationCap, ImageUp, PenLine, School, Smartphone } from "lucide-react";
import { Badge } from "@syllo/ui";
import type { IntegrationStatus } from "@/lib/integrations-status";
import { useT } from "@/lib/i18n/client";

export const INTEGRATION_ICONS: Record<IntegrationStatus["id"], typeof School> = {
  manual: PenLine,
  screenshot_import: ImageUp,
  text_import: ClipboardPaste,
  pdf_import: FileText,
  ics_import: FileUp,
  google_calendar: CalendarSync,
  outlook_calendar: CalendarSync,
  device_calendar: Smartphone,
  eklase: School,
  mykoob: School,
  google_classroom: GraduationCap,
  teams_education: GraduationCap,
  moodle: GraduationCap,
};
const VARIANT: Record<string, "success" | "warning" | "neutral" | "outline"> = { available: "success", requires_configuration: "warning", requires_partnership: "warning", planned: "neutral", unavailable: "outline" };

/** Availability badge text for any registry state. */
export function useAvailabilityLabel() {
  const t = useT();
  return (a: string) => (t(`integrationsWeb.status.${a}`) === `integrationsWeb.status.${a}` ? t("integrationsWeb.status.unavailable") : t(`integrationsWeb.status.${a}`));
}

export function IntegrationsList({ statuses, only }: { statuses: IntegrationStatus[]; only?: IntegrationStatus["id"][] }) {
  const t = useT();
  const label = useAvailabilityLabel();
  const list = only ? statuses.filter((s) => only.includes(s.id)) : statuses;
  return (
    <ul className="divide-y divide-border rounded-[14px] border border-border">
      {list.map((s) => {
        const Icon = INTEGRATION_ICONS[s.id];
        return (
          <li key={s.id} className="flex items-start gap-3 px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-background-secondary">
              <Icon aria-hidden className="size-[18px] text-foreground-secondary" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium">{t(s.nameKey)}</p>
              <p className="text-small text-foreground-secondary">{s.reason ? t(s.reason.key, s.reason.params as Record<string, string>) : t(s.descriptionKey)}</p>
            </div>
            <Badge variant={VARIANT[s.availability] ?? "outline"}>{label(s.availability)}</Badge>
          </li>
        );
      })}
    </ul>
  );
}
