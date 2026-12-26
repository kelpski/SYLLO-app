"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, Kbd } from "@syllo/ui";
import { useT } from "@/lib/i18n/client";

const SHORTCUTS: [string, string][] = [
  ["N", "tasksPage.shortcuts.new"],
  ["/", "tasksPage.shortcuts.search"],
  ["J / K", "tasksPage.shortcuts.move"],
  ["X", "tasksPage.shortcuts.select"],
  ["C", "tasksPage.shortcuts.complete"],
  ["Enter", "tasksPage.shortcuts.open"],
  ["#", "tasksPage.shortcuts.delete"],
  ["Esc", "tasksPage.shortcuts.clear"],
  ["⌘K", "tasksPage.shortcuts.palette"],
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" closeLabel={t("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{t("shellWeb.shortcutsTitle")}</DialogTitle>
        </DialogHeader>
        <dl className="space-y-2">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between text-small">
              <dt>{t(label)}</dt>
              <dd>
                <Kbd>{key}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
