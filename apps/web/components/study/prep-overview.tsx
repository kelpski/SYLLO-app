"use client";

import { isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { useCanUseStudyHelp } from "@/lib/billing/status";
import type { RevisionPlanOutput } from "@syllo/ai";
import type { StudyPlanVersionRow, SubjectRow } from "@syllo/database";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  ProgressBar,
  useToast,
} from "@syllo/ui";
import { CalendarPlus, ClipboardCheck, GraduationCap, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRegion } from "@/components/app-session";
import { useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { buildTargets, planStructure, targetEvidence, type PrepTarget, type TargetEvidence } from "@/lib/study/prep";
import {
  apiErrorKey,
  isRequiresConfiguration,
  STUDY_ROOT,
  useAiStatus,
  useAllTasks,
  useAssessments,
  useAttempts,
  useLinkedSessions,
  usePlanVersions,
  useQuizzes,
  useStudyApi,
  useStudyPlans,
} from "@/lib/study/queries";
import { daysUntil } from "@/lib/study/readiness";
import { acceptPlanVersion } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { localIsoDate, type IsoDate } from "@/lib/time";
import { useNow } from "@/lib/use-now";
import { AiLabel, AiRequiresConfiguration, InfoNote, LoadingCards, QueryError, SubjectLabel } from "./common";
import { ScheduleSessionsDialog } from "./schedule-sessions-dialog";
import { withContentKeys } from "@syllo/utils";

type PlanSession = RevisionPlanOutput["sessions"][number];

const proposalOf = (v: StudyPlanVersionRow | undefined): RevisionPlanOutput | null => {
  const p = v?.proposal as unknown as RevisionPlanOutput | undefined;
  return p && Array.isArray(p.sessions) ? p : null;
};

export function PrepOverview({ onPracticeTest }: { onPracticeTest: (t: PrepTarget) => void }) {
  const st = useST();
  const fmt = useFormat();
  const now = useNow();
  const { timeZone } = useRegion();
  const today = localIsoDate(now, timeZone);
  const assessments = useAssessments();
  const tasks = useAllTasks();
  const subjects = useSubjects(true);
  const quizzes = useQuizzes();
  const attempts = useAttempts();
  const plans = useStudyPlans();
  const [planFor, setPlanFor] = useState<PrepTarget | null>(null);

  const targets = useMemo(() => buildTargets(assessments.data ?? [], tasks.data ?? [], today), [assessments.data, tasks.data, today]);
  const sessions = useLinkedSessions(
    targets.map((t) => t.assessmentId).filter((x): x is string => Boolean(x)),
    targets.map((t) => t.task?.id).filter((x): x is string => Boolean(x)),
  );
  /** A target's plan: by its assessment, else by its task (study_plans.task_id). */
  const planFor_ = useMemo(() => {
    const byAssessment = new Map((plans.data ?? []).filter((p) => p.assessment_id).map((p) => [p.assessment_id!, p]));
    const byTask = new Map((plans.data ?? []).filter((p) => p.task_id).map((p) => [p.task_id!, p]));
    return (t: PrepTarget) => (t.assessmentId ? byAssessment.get(t.assessmentId) : undefined) ?? (t.task ? byTask.get(t.task.id) : undefined);
  }, [plans.data]);
  const versions = usePlanVersions((plans.data ?? []).map((p) => p.id));
  const versionByPlan = useMemo(() => {
    const m = new Map<string, StudyPlanVersionRow>();
    for (const v of versions.data ?? []) if (!m.has(v.plan_id)) m.set(v.plan_id, v);
    return m;
  }, [versions.data]);
  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);

  if (assessments.isPending || tasks.isPending) return <LoadingCards count={3} />;
  if (assessments.isError || tasks.isError) return <QueryError onRetry={() => { void assessments.refetch(); void tasks.refetch(); }} />;
  if (targets.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<GraduationCap />}
          title={st("prep.emptyTitle")}
          description={st("prep.emptyBody")}
          actions={
            <Button asChild variant="outline">
              <Link href="/assignments">{st("prep.addTest")}</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <InfoNote>{st("ai.disclaimers.readiness")}</InfoNote>
      <ul className="grid gap-4 lg:grid-cols-2">
        {targets.map((t) => {
          const plan = planFor_(t);
          const proposal = plan ? proposalOf(versionByPlan.get(plan.id)) : null;
          const ev = targetEvidence(t, { sessions: sessions.data ?? [], quizzes: quizzes.data ?? [], attempts: attempts.data ?? [], planSessions: proposal?.sessions ?? null });
          return (
            <li key={t.key}>
              <TargetCard
                target={t}
                evidence={ev}
                subject={t.subjectId ? subjectById.get(t.subjectId) : undefined}
                days={t.date ? daysUntil(t.date, today) : null}
                dateLabel={t.date ? fmt.dateOnly(t.date as IsoDate, "weekdayDayMonth") : null}
                hasPlan={Boolean(proposal)}
                onPlan={() => setPlanFor(t)}
                onPracticeTest={() => onPracticeTest(t)}
                fmtDuration={fmt.duration}
              />
            </li>
          );
        })}
      </ul>
      {planFor ? (
        <RevisionPlanDialog
          target={planFor}
          subject={planFor.subjectId ? subjectById.get(planFor.subjectId) : undefined}
          version={(() => {
            const p = planFor_(planFor);
            return p ? versionByPlan.get(p.id) ?? null : null;
          })()}
          onClose={() => setPlanFor(null)}
        />
      ) : null}
    </div>
  );
}

function TargetCard({
  target,
  evidence,
  subject,
  days,
  dateLabel,
  hasPlan,
  onPlan,
  onPracticeTest,
  fmtDuration,
}: {
  target: PrepTarget;
  evidence: TargetEvidence;
  subject: SubjectRow | undefined;
  days: number | null;
  dateLabel: string | null;
  hasPlan: boolean;
  onPlan: () => void;
  onPracticeTest: () => void;
  fmtDuration: (m: number) => string;
}) {
  const st = useST();
  const r = evidence.readiness;
  const prepPercent = Math.round(Math.min(1, r.completedMinutes / Math.max(1, r.target.minutes)) * 100);
  return (
    <Card className="flex h-full flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-body-lg font-semibold">{target.title}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-small text-foreground-secondary">
            <SubjectLabel subject={subject} />
            <span>·</span>
            <span>{st(`prep.types.${["test", "exam", "summative_assessment", "formative_assessment"].includes(target.type) ? target.type : "other"}`)}</span>
            {dateLabel ? (
              <>
                <span>·</span>
                <span>{dateLabel}</span>
              </>
            ) : null}
          </p>
        </div>
        {days !== null ? (
          <Badge variant={days <= 2 ? "urgent" : days <= 7 ? "warning" : "neutral"} size="md" className="shrink-0">
            {st("prep.daysLeft", { count: days })}
          </Badge>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-small">
          <span>{st("prep.preparation")}</span>
          <span className="tabular-nums text-foreground-secondary">
            {st("prep.minutesOf", { done: fmtDuration(r.completedMinutes), target: fmtDuration(r.target.minutes) })}
          </span>
        </div>
        <ProgressBar value={prepPercent} label={st("prep.preparation")} valueText={`${prepPercent}%`} tone="primary" />
        <p className="text-caption text-foreground-muted">
          {st(`prep.targetSource.${r.target.source}`)}
          {r.remainingMinutes > 0 ? ` · ${st("prep.remaining", { time: fmtDuration(r.remainingMinutes) })}` : ""}
          {evidence.plannedSessions.length ? ` · ${st("prep.plannedSessions", { count: evidence.plannedSessions.length })}` : ""}
        </p>
      </div>

      <div className="rounded-control bg-background-secondary p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-small font-medium">{st("prep.readiness")}</span>
          {r.status === "estimate" ? <Badge variant={r.band === "well_prepared" || r.band === "on_track" ? "success" : r.band === "building" ? "warning" : "neutral"}>{st(`prep.bands.${r.band}`)}</Badge> : null}
        </div>
        {r.status === "no_evidence" ? (
          <p className="mt-1 text-caption text-foreground-secondary">{st("prep.noEvidence")}</p>
        ) : (
          <>
            <p className="mt-1 text-[22px] font-semibold tabular-nums">{r.score}<span className="text-small font-normal text-foreground-muted"> / 100</span></p>
            <p className="text-caption text-foreground-secondary">
              {st("prep.evidence", { sessions: r.sessionCount, attempts: r.attemptCount })}
              {r.practice !== null ? ` · ${st("prep.avgScore", { percent: Math.round(r.practice * 100) })}` : ""}
            </p>
            {!r.knowledgeVerified ? <p className="mt-1 text-caption text-foreground-muted">{st("prep.unverified")}</p> : null}
          </>
        )}
        <p className="mt-2 text-caption text-foreground-secondary">{st("prep.notGuarantee")}</p>
      </div>

      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant={hasPlan ? "outline" : "ai"} leadingIcon={hasPlan ? <CalendarPlus /> : <Sparkles />} onClick={onPlan}>
          {hasPlan ? st("prep.openPlan") : st("prep.createPlan")}
        </Button>
        <Button size="sm" variant="outline" leadingIcon={<ClipboardCheck />} onClick={onPracticeTest}>
          {st("prep.practiceTest")}
        </Button>
        {target.task ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={`/focus?taskId=${target.task.id}`}><Timer /> {st("prep.focus")}</Link>
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function RevisionPlanDialog({ target, subject, version, onClose }: { target: PrepTarget; subject: SubjectRow | undefined; version: StudyPlanVersionRow | null; onClose: () => void }) {
  const st = useST();
  const locale = useLocale();
  const fmt = useFormat();
  const db = useSupabase();
  const api = useStudyApi();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const status = useAiStatus();
  const [current, setCurrent] = useState<StudyPlanVersionRow | null>(version);
  const [loading, setLoading] = useState(false);
  const [dailyMinutes, setDailyMinutes] = useState("");
  const [scheduling, setScheduling] = useState(false);
  const [configMissing, setConfigMissing] = useState(false);
  const [needsPremium, setNeedsPremium] = useState(false);
  const canPlan = useCanUseStudyHelp("exam_prep.personalised");
  const assessmentId = target.assessmentId;
  const proposal = proposalOf(current ?? undefined);

  const generate = async () => {
    setLoading(true);
    try {
      const minutes = Number(dailyMinutes);
      const res = await api.post<{ planId: string; version: StudyPlanVersionRow }>("/api/v1/study/plans/generate", {
        ...(assessmentId ? { assessmentId } : target.task ? { taskId: target.task.id } : {}),
        locale,
        ...(Number.isFinite(minutes) && minutes >= 10 ? { dailyMinutes: Math.round(minutes) } : {}),
      });
      setCurrent(res.version);
      await invalidate(STUDY_ROOT);
    } catch (e) {
      if (isRequiresConfiguration(e)) setConfigMissing(true);
      else if (isProRequired(e)) setNeedsPremium(true);
      else toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  const structure = proposal ? planStructure(proposal.sessions) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl" closeLabel={st("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{st("plan.title", { title: target.title })}</DialogTitle>
          <DialogDescription>
            <SubjectLabel subject={subject} /> {target.date ? `· ${fmt.dateOnly(target.date as IsoDate, "long")}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-5 overflow-auto pr-1">
          {status.data?.ai === "requires_configuration" || configMissing ? <AiRequiresConfiguration /> : null}
          {!proposal && (needsPremium || canPlan === false) ? <ProUpgradeCard feature="examPrep" /> : null}
          {!proposal ? (
            status.data?.ai === "requires_configuration" || configMissing || needsPremium || canPlan === false ? null : (
              <div className="space-y-3">
                <p className="text-small text-foreground-secondary">{st("plan.intro")}</p>
                <Field label={st("plan.dailyMinutes")} hint={st("plan.dailyMinutesHint")}>
                  <Input type="number" min={10} max={300} value={dailyMinutes} onChange={(e) => setDailyMinutes(e.target.value)} className="w-28" />
                </Field>
                <Button variant="ai" leadingIcon={<Sparkles />} loading={loading} loadingText={st("ai.thinking")} onClick={generate}>
                  {st("plan.generate")}
                </Button>
              </div>
            )
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <AiLabel />
                {current?.accepted_at ? <Badge variant="success">{st("plan.accepted")}</Badge> : <Badge variant="outline">{st("plan.draft")}</Badge>}
                <span className="text-caption text-foreground-muted">{st("plan.total", { time: fmt.duration(structure!.totalMinutes), count: proposal.sessions.length })}</span>
              </div>
              <p className="text-small">{proposal.summary}</p>
              {structure!.topics.length ? (
                <section>
                  <h3 className="mb-2 text-small font-semibold">{st("plan.topics")}</h3>
                  <ul className="space-y-1.5">
                    {structure!.topics.map((tp) => (
                      <li key={tp.topic} className="flex items-center gap-3 text-small">
                        <span className="min-w-0 flex-1 truncate">{tp.topic}</span>
                        <span className="tabular-nums text-foreground-muted">{fmt.duration(tp.minutes)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <section>
                <h3 className="mb-2 text-small font-semibold">{st("plan.sessions")}</h3>
                <ol className="space-y-2">
                  {withContentKeys(proposal.sessions, (s: PlanSession) => `${s.date} ${s.startTime ?? ""} ${s.focus}`).map(({ key, item: s }) => {
                    const isFinal = structure!.finalRevision === s;
                    const isMilestone = structure!.milestones.includes(s);
                    return (
                      <li key={key} className="rounded-control border border-border p-3 text-small">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{fmt.dateOnly(s.date as IsoDate, "weekdayDayMonth")}</span>
                          {s.startTime ? <span className="text-foreground-muted">{s.startTime}</span> : null}
                          <span className="text-foreground-muted">· {fmt.duration(s.durationMinutes)}</span>
                          <Badge variant="neutral">{st(`plan.methods.${s.method}`)}</Badge>
                          {isMilestone ? <Badge variant="primary">{st("plan.milestone")}</Badge> : null}
                          {isFinal ? <Badge variant="secondary">{st("plan.finalRevision")}</Badge> : null}
                        </div>
                        <p className="mt-1">{s.focus}</p>
                        {s.activities.length ? <p className="text-caption text-foreground-secondary">{s.activities.join(" · ")}</p> : null}
                      </li>
                    );
                  })}
                </ol>
              </section>
              {proposal.tips.length ? (
                <section>
                  <h3 className="mb-1 text-small font-semibold">{st("plan.tips")}</h3>
                  <ul className="list-disc pl-5 text-small text-foreground-secondary">
                    {withContentKeys(proposal.tips).map(({ key, item: tip }) => (
                      <li key={key}>{tip}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {proposal.assumptions.length ? (
                <section>
                  <h3 className="mb-1 text-small font-semibold">{st("plan.assumptions")}</h3>
                  <ul className="list-disc pl-5 text-caption text-foreground-muted">
                    {withContentKeys(proposal.assumptions).map(({ key, item: a }) => (
                      <li key={key}>{a}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button leadingIcon={<CalendarPlus />} onClick={() => setScheduling(true)} disabled={proposal.sessions.length === 0}>
                  {st("plan.schedule")}
                </Button>
                <Button variant="ghost" loading={loading} onClick={generate}>
                  {st("plan.regenerate")}
                </Button>
              </div>
              <InfoNote>{st("ai.disclaimers.general")}</InfoNote>
            </>
          )}
        </div>
        {scheduling && proposal && current ? (
          <ScheduleSessionsDialog
            open
            onOpenChange={(o) => !o && setScheduling(false)}
            proposals={proposal.sessions.map((s) => ({ title: `${target.title}: ${s.focus}`.slice(0, 200), date: s.date, startTime: s.startTime, minutes: s.durationMinutes }))}
            links={{ assessmentId, subjectId: target.subjectId, taskId: target.task?.id ?? null, planVersionId: current.id }}
            onScheduled={async () => {
              await acceptPlanVersion(db, current.plan_id, current.id);
              setCurrent({ ...current, accepted_at: new Date().toISOString() });
              await invalidate(STUDY_ROOT);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
