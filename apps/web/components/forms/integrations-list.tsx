"use client";

import { CalendarSync, FileUp, GraduationCap, School } from "lucide-react";
import { Badge } from "@syllo/ui";
import type { IntegrationStatus } from "@/lib/integrations-status";
import { useT } from "@/lib/i18n/client";

const ICONS = { eklase: School, google_calendar: CalendarSync, outlook: CalendarSync, ics: FileUp, google_classroom: GraduationCap, mykoob: School } as const;
const VARIANT = { available: "success", requires_configuration: "warning", planned: "neutral", unavailable: "outline" } as const;

export function IntegrationsList({ statuses, only }: { statuses: IntegrationStatus[]; only?: IntegrationStatus["id"][] }) {
  const t = useT();
  const list = only ? statuses.filter((s) => only.includes(s.id)) : statuses;
  return (
    <ul className="divide-y divide-border rounded-[14px] border border-border">
      {list.map((s) => {
        const Icon = ICONS[s.id];
        return (
          <li key={s.id} className="flex items-start gap-3 px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-background-secondary">
              <Icon aria-hidden className="size-[18px] text-foreground-secondary" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium">{t(`integrationsWeb.names.${s.id}`)}</p>
              <p className="text-small text-foreground-secondary">{t(`integrationsWeb.details.${s.id}.${s.availability}`)}</p>
            </div>
            <Badge variant={VARIANT[s.availability]}>{t(`integrationsWeb.status.${s.availability}`)}</Badge>
          </li>
        );
      })}
    </ul>
  );
}
