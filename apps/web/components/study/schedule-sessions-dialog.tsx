"use client";

import { createStudySessions } from "@syllo/database";
import {
  Button,
  Checkbox,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  TimeInput,
  useToast,
} from "@syllo/ui";
import { useState } from "react";
import { useRegion } from "@/components/app-session";
import { errorKey, useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { STUDY_ROOT } from "@/lib/study/queries";
import { useST } from "@/lib/study/use-st";
import { zonedTimeToInstant, type IsoDate } from "@/lib/time";

export interface SessionProposal {
  title: string;
  date: string;
  startTime: string | null;
  minutes: number;
}

/**
 * Preview → confirm: proposed study sessions are only written to study_sessions after the
 * student reviews (and may edit or untick) each one.
 */
export function ScheduleSessionsDialog({
  open,
  onOpenChange,
  proposals,
  links,
  title,
  onScheduled,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  proposals: readonly SessionProposal[];
  links: { taskId?: string | null; subjectId?: string | null; assessmentId?: string | null; planVersionId?: string | null };
  title?: string;
  onScheduled?: () => void;
}) {
  const st = useST();
  const db = useSupabase();
  const { timeZone } = useRegion();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [rows, setRows] = useState(() => proposals.map((p) => ({ ...p, id: crypto.randomUUID(), startTime: p.startTime ?? "17:00", keep: true })));
  const [saving, setSaving] = useState(false);

  const keep = rows.filter((r) => r.keep && r.minutes > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.date));

  const confirm = async () => {
    setSaving(true);
    try {
      await createStudySessions(
        db,
        keep.map((r) => {
          const start = zonedTimeToInstant(r.date as IsoDate, r.startTime, timeZone);
          return {
            title: r.title.slice(0, 200),
            starts_at: start.toISOString(),
            ends_at: new Date(start.getTime() + r.minutes * 60_000).toISOString(),
            planned_minutes: Math.min(1440, Math.max(1, Math.round(r.minutes))),
            status: "planned" as const,
            task_id: links.taskId ?? null,
            subject_id: links.subjectId ?? null,
            assessment_id: links.assessmentId ?? null,
            plan_version_id: links.planVersionId ?? null,
          };
        }),
      );
      await invalidate(STUDY_ROOT, "calendar");
      toast({ title: st("schedule.done", { count: keep.length }), variant: "success" });
      onScheduled?.();
      onOpenChange(false);
    } catch (e) {
      toast({ title: st(errorKey(e)), variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" closeLabel={st("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{title ?? st("schedule.title")}</DialogTitle>
          <DialogDescription>{st("schedule.description")}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] space-y-2 overflow-auto">
          {rows.map((r, i) => (
            <li key={r.id} className="grid grid-cols-[auto_1fr] items-center gap-3 rounded-control bg-background-secondary p-3 sm:grid-cols-[auto_1fr_auto_auto_auto]">
              <Checkbox checked={r.keep} onCheckedChange={(v) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, keep: v === true } : x)))} aria-label={st("schedule.include")} />
              <Input value={r.title} onChange={(e) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} aria-label={st("schedule.sessionTitle")} />
              <DateInput value={r.date} onValueChange={(v) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, date: v } : x)))} aria-label={st("schedule.date")} />
              <TimeInput value={r.startTime} onValueChange={(v) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, startTime: v } : x)))} aria-label={st("schedule.time")} />
              <label className="flex items-center gap-1 text-small">
                <Input
                  type="number"
                  min={5}
                  max={240}
                  value={r.minutes}
                  onChange={(e) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, minutes: Math.max(0, Math.min(240, Number(e.target.value) || 0)) } : x)))}
                  className="w-20"
                  aria-label={st("schedule.minutes")}
                />
                {st("schedule.min")}
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {st("ai.confirmation.cancel")}
          </Button>
          <Button onClick={confirm} loading={saving} disabled={keep.length === 0}>
            {st("schedule.confirm", { count: keep.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
