"use client";

import type { SubjectRow } from "@syllo/database";
import { AiGlyph, Badge, Card, ErrorState, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, SubjectDot, cn } from "@syllo/ui";
import { Info, PlugZap } from "lucide-react";
import type { ReactNode } from "react";
import { hexToColorKey } from "@/lib/subjects/appearance";
import { useST } from "@/lib/study/use-st";

/** Every AI-generated item carries this label. */
export function AiLabel({ className, text }: { className?: string; text?: string }) {
  const st = useST();
  return (
    <Badge variant="ai" className={className} title={st("ai.labelHint")}>
      <AiGlyph size={12} animated={false} aria-hidden /> {text ?? st("ai.label")}
    </Badge>
  );
}

/** Honest state when AI isn't configured on the server. Manual features keep working. */
export function AiRequiresConfiguration({ className, compact }: { className?: string; compact?: boolean }) {
  const st = useST();
  return (
    <div className={cn("flex items-start gap-3 rounded-card border border-dashed border-border-strong bg-background-secondary p-4", className)} role="status">
      <PlugZap aria-hidden className="mt-0.5 size-5 shrink-0 text-foreground-muted" />
      <div className="space-y-1">
        <p className="text-small font-medium">{st("ai.states.notConfigured")}</p>
        {!compact ? <p className="text-small text-foreground-secondary">{st("common2.manualStillWorks")}</p> : null}
      </div>
    </div>
  );
}

export function InfoNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-caption text-foreground-muted", className)}>
      <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function SubjectLabel({ subject, className }: { subject: Pick<SubjectRow, "name" | "color"> | null | undefined; className?: string }) {
  const st = useST();
  if (!subject) return <span className={cn("text-foreground-muted", className)}>{st("common2.noSubject")}</span>;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <SubjectDot color={hexToColorKey(subject.color, subject.name)} />
      <span className="truncate">{subject.name}</span>
    </span>
  );
}

export const NONE = "__none__";

export function SubjectSelect({
  subjects,
  value,
  onChange,
  allowNone = true,
  noneLabel,
  id,
  ariaLabel,
}: {
  subjects: readonly SubjectRow[];
  value: string | null;
  onChange: (v: string | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
  id?: string;
  ariaLabel?: string;
}) {
  const st = useST();
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger id={id} aria-label={ariaLabel ?? st("common2.subject")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {allowNone ? <SelectItem value={NONE}>{noneLabel ?? st("common2.noSubject")}</SelectItem> : null}
        {subjects
          .filter((s) => !s.archived_at)
          .map((s) => (
            <SelectItem key={s.id} value={s.id}>
              <SubjectLabel subject={s} />
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

export function LoadingCards({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, n) => (
        <Skeleton key={`skeleton-${n}`} className="h-32 rounded-card" />
      ))}
    </div>
  );
}

export function QueryError({ onRetry, description }: { onRetry?: () => void; description?: string }) {
  const st = useST();
  return (
    <Card>
      <ErrorState title={st("errors.server.title")} description={description ?? st("errors.server.description")} {...(onRetry ? { onRetry, retryLabel: st("common.actions.retry") } : {})} />
    </Card>
  );
}

export function StatTile({ label, value, hint, icon, className }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <Card className={cn("flex flex-col gap-1 p-4", className)}>
      <span className="flex items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-foreground-muted">
        {icon}
        {label}
      </span>
      <span className="text-[24px] font-semibold tabular-nums tracking-tight">{value}</span>
      {hint ? <span className="text-caption text-foreground-secondary">{hint}</span> : null}
    </Card>
  );
}

export function SectionTitle({ children, actions, className }: { children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex flex-wrap items-center justify-between gap-2", className)}>
      <h2 className="text-h4 font-semibold">{children}</h2>
      {actions}
    </div>
  );
}
