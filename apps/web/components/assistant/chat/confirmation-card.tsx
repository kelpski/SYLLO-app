"use client";

import { CalendarClock, ListChecks, Sparkles } from "lucide-react";
import Link from "next/link";
import { Button, Card, Spinner } from "@syllo/ui";
import { withContentKeys } from "@syllo/utils";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { useNow } from "@/lib/use-now";
import type { Confirmation } from "./types";

/** Preview of a pending change with Confirm / Cancel. Task changes render as cards, sessions as a calendar preview. */
export function ConfirmationCard({ c, onDecide }: { c: Confirmation; onDecide: (confirm: boolean) => void }) {
  const t = useT();
  const f = useFormat();
  const now = useNow();
  const expired = c.state === "pending" && Date.parse(c.expiresAt) < now.getTime();
  const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v : null);
  return (
    <Card variant="ai" padding="md" className="space-y-3" data-testid="ai-confirmation">
      <div className="flex items-start gap-2">
        <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-ai-text" />
        <div>
          <p className="text-label">{t("ai.confirmation.title")}</p>
          <p className="text-body">{t(c.preview.summary.key, c.preview.summary.params)}</p>
        </div>
      </div>
      <ul className="space-y-1.5">
        {withContentKeys(c.preview.changes.slice(0, 8), (ch) => `${ch.kind}:${ch.entity}:${ch.entityId ?? ""}:${ch.label}`).map(({ key, item: ch }) => {
          const after = ch.after ?? {};
          const start = iso(after.start) ?? iso((after as { to?: { start?: string } }).to?.start);
          const due = typeof after.dueDate === "string" ? after.dueDate : typeof after.due_date === "string" ? after.due_date : null;
          return (
            <li key={key} className="flex items-center gap-3 rounded-[12px] border border-border bg-card px-3 py-2">
              {ch.entity === "study_session" || ch.entity === "event" ? <CalendarClock aria-hidden className="size-4 text-foreground-muted" /> : <ListChecks aria-hidden className="size-4 text-foreground-muted" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-small font-medium">{ch.label}</p>
                <p className="text-caption text-foreground-muted">
                  {t(`assistantWeb.change.${ch.kind}`)}
                  {start ? ` · ${f.date(start, "short")} ${f.time(start)}` : due ? ` · ${f.dueLabel(due, due)}` : ""}
                </p>
              </div>
              {ch.entity === "task" && ch.entityId ? (
                <Link href={`/assignments?task=${ch.entityId}`} className="text-caption font-medium text-primary-text hover:underline">
                  {t("planWeb.openTask")}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {c.preview.impact.deletions || c.preview.impact.deadlineChanges || c.preview.impact.protectedCommitments ? (
        <p className="text-caption text-warning-text">
          {[
            c.preview.impact.deletions ? t("assistantWeb.impact.deletions", { count: c.preview.impact.deletions }) : null,
            c.preview.impact.deadlineChanges ? t("assistantWeb.impact.deadlines", { count: c.preview.impact.deadlineChanges }) : null,
            c.preview.impact.protectedCommitments ? t("assistantWeb.impact.protected", { count: c.preview.impact.protectedCommitments }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {c.state === "pending" && !expired ? (
        <div className="flex gap-2">
          <Button size="sm" variant="ai" onClick={() => onDecide(true)}>
            {t("ai.confirmation.confirm")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
            {t("ai.confirmation.cancel")}
          </Button>
        </div>
      ) : c.state === "confirming" ? (
        <Spinner className="size-4" />
      ) : (
        <p className="text-small text-foreground-secondary">
          {c.state === "done" ? t("ai.confirmation.done") : c.state === "declined" ? t("ai.confirmation.cancelled") : c.state === "failed" ? c.error : t("ai.confirmation.expired")}
        </p>
      )}
    </Card>
  );
}
