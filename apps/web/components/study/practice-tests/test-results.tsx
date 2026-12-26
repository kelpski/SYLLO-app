"use client";

import type { QuizAnswerRow, QuizRow } from "@syllo/database";
import { Badge, Button, Card, ProgressBar, cn, useToast } from "@syllo/ui";
import { withContentKeys } from "@syllo/utils";
import { CalendarPlus, CheckCircle2, Clock, Sparkles, XCircle } from "lucide-react";
import { useState } from "react";
import { useRegion } from "@/components/app-session";
import { useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale } from "@/lib/i18n/client";
import { apiErrorKey, STUDY_ROOT, useAiStatus, useStudyApi } from "@/lib/study/queries";
import { knowledgeGaps, recommendRevision, scoreAttempt, type AnswerValue, type PracticeQuestion, type ScoredAnswer } from "@/lib/study/quiz";
import { updateAnswerEvaluation, updateAttemptScore } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { addDays, localIsoDate } from "@/lib/time";
import { AiLabel, InfoNote } from "../common";
import { ScheduleSessionsDialog } from "../schedule-sessions-dialog";
import { answerText, correctAnswerText, pendingMax } from "./answer-text";

interface Evaluation {
  source: "ai" | "self";
  points: number;
  feedback?: string;
  missingPoints?: string[];
}

export function TestResults({
  quiz,
  questions,
  answers,
  initial,
  onClose,
}: {
  quiz: QuizRow;
  questions: PracticeQuestion[];
  answers: Record<string, AnswerValue>;
  initial: { scored: ScoredAnswer[]; rows: QuizAnswerRow[]; completedAt: Date };
  onClose: () => void;
}) {
  const st = useST();
  const locale = useLocale();
  const db = useSupabase();
  const api = useStudyApi();
  const { timeZone } = useRegion();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const aiStatus = useAiStatus();
  const [scored, setScored] = useState(initial.scored);
  const [evals, setEvals] = useState<Record<string, Evaluation>>({});
  const [evaluating, setEvaluating] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const total = scoreAttempt(scored);
  const rowByQuestion = new Map(initial.rows.map((r) => [r.question_id, r]));
  const gaps = knowledgeGaps(questions, scored, { fallbackTopic: st("tests.generalTopic") });
  const today = localIsoDate(new Date(), timeZone);
  const proposals = recommendRevision(gaps, today, (d, n) => addDays(d as never, n));

  const applyEvaluation = async (q: PracticeQuestion, e: Evaluation) => {
    const points = Math.round(e.points * q.points * 100) / 100;
    const next = scored.map((s) => (s.questionId === q.id ? { ...s, pointsAwarded: points, isCorrect: e.points >= 0.999 } : s));
    setScored(next);
    setEvals((cur) => ({ ...cur, [q.id]: e }));
    const row = rowByQuestion.get(q.id);
    if (row) {
      try {
        await updateAnswerEvaluation(db, row.id, { is_correct: e.points >= 0.999, points_awarded: points });
        await updateAttemptScore(db, row.attempt_id, scoreAttempt(next).score);
      } catch {
        // The evaluation stays visible on screen, but the student must know it was not saved.
        toast({ title: st("errors.server.description"), variant: "error" });
      }
    }
    await invalidate(STUDY_ROOT);
  };

  const aiEvaluate = async (q: PracticeQuestion) => {
    const a = answers[q.id];
    if (!a || a.kind !== "open") return;
    setEvaluating(q.id);
    try {
      const res = await api.post<{ score: number; feedback: string; missingPoints: string[] }>("/api/v1/study/quizzes/evaluate", { questionId: q.id, answer: a.text, locale });
      await applyEvaluation(q, { source: "ai", points: res.score, feedback: res.feedback, missingPoints: res.missingPoints });
    } catch (e) {
      toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setEvaluating(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card className="space-y-3 p-6 text-center">
        <h2 className="text-h3 font-semibold">{quiz.title}</h2>
        <p className="text-[40px] font-semibold tabular-nums">{total.percent === null ? "—" : `${Math.round(total.percent)}%`}</p>
        <p className="text-foreground-secondary">{st("tests.scoreLine", { score: total.score, max: total.maxScore - pendingMax(scored), correct: total.correctCount, total: questions.length })}</p>
        {total.pendingCount ? <p className="text-small text-warning-text">{st("tests.pending", { count: total.pendingCount })}</p> : null}
        <div className="flex justify-center gap-2">
          <Button variant="outline" onClick={onClose}>
            {st("common.actions.done")}
          </Button>
        </div>
      </Card>

      {gaps.length ? (
        <Card className="space-y-3 p-5">
          <h3 className="font-semibold">{st("tests.gaps")}</h3>
          <ul className="space-y-2">
            {gaps.map((g) => (
              <li key={g.topic} className="flex items-center gap-3 text-small">
                <span className="min-w-0 flex-1 truncate">{g.topic}</span>
                <span className="tabular-nums text-foreground-muted">{st("tests.gapLine", { correct: g.correct, total: g.total })}</span>
                <ProgressBar className="w-28" value={g.accuracy * 100} label={g.topic} tone="warning" />
              </li>
            ))}
          </ul>
          {proposals.length ? (
            <>
              <p className="text-small text-foreground-secondary">{st("tests.recommendation", { count: proposals.length })}</p>
              <Button leadingIcon={<CalendarPlus />} onClick={() => setScheduling(true)}>
                {st("tests.planRevision")}
              </Button>
            </>
          ) : null}
        </Card>
      ) : total.percent !== null ? (
        <InfoNote>{st("tests.noGaps")}</InfoNote>
      ) : null}

      <section className="space-y-3">
        <h3 className="font-semibold">{st("tests.review")}</h3>
        {questions.map((q, i) => {
          const s = scored.find((x) => x.questionId === q.id)!;
          const e = evals[q.id];
          const a = answers[q.id];
          return (
            <Card key={q.id} className={cn("space-y-2 p-4", s.isCorrect === false && "border-urgent/40")}>
              <div className="flex items-start gap-2">
                {s.isCorrect === true ? <CheckCircle2 aria-label={st("study.quizzes.correct")} className="mt-0.5 size-5 shrink-0 text-success" /> : s.isCorrect === false ? <XCircle aria-label={st("study.quizzes.incorrect")} className="mt-0.5 size-5 shrink-0 text-urgent" /> : <Clock aria-label={st("tests.openPending")} className="mt-0.5 size-5 shrink-0 text-foreground-muted" />}
                <p className="font-medium">
                  {i + 1}. {q.prompt}
                </p>
              </div>
              <p className="text-small">
                <span className="text-foreground-muted">{st("tests.yourAnswer")}: </span>
                {answerText(q, a, st) || <em className="text-foreground-muted">{st("tests.noAnswer")}</em>}
              </p>
              {s.isCorrect !== true ? (
                <p className="text-small">
                  <span className="text-foreground-muted">{q.type === "open" ? st("tests.sampleAnswer") : st("tests.correctLabel")}: </span>
                  {correctAnswerText(q, st)}
                </p>
              ) : null}
              {q.explanation ? <p className="text-small text-foreground-secondary">{q.explanation}</p> : null}
              {q.correct.kind === "number" && q.correct.workedSolution && s.isCorrect !== true ? <p className="whitespace-pre-wrap text-small text-foreground-secondary">{q.correct.workedSolution}</p> : null}
              {q.type === "open" && a ? (
                e ? (
                  <div className="space-y-1 rounded-control bg-background-secondary p-3 text-small">
                    {e.source === "ai" ? <AiLabel text={st("tests.aiEvaluation")} /> : <Badge variant="neutral">{st("tests.selfEvaluation")}</Badge>}
                    <p>{st("tests.points", { points: Math.round(e.points * q.points * 100) / 100, max: q.points })}</p>
                    {e.feedback ? <p className="text-foreground-secondary">{e.feedback}</p> : null}
                    {e.missingPoints?.length ? <ul className="list-disc pl-5 text-foreground-secondary">{withContentKeys(e.missingPoints).map(({ key, item: m }) => <li key={key}>{m}</li>)}</ul> : null}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {q.correct.kind === "open" && q.correct.rubric.length ? (
                      <ul className="w-full list-disc pl-5 text-caption text-foreground-secondary">{withContentKeys(q.correct.rubric).map(({ key, item: r }) => <li key={key}>{r}</li>)}</ul>
                    ) : null}
                    <span className="text-caption text-foreground-muted">{st("tests.selfCheck")}</span>
                    {([1, 0.5, 0] as const).map((p) => (
                      <Button key={p} size="sm" variant="outline" onClick={() => void applyEvaluation(q, { source: "self", points: p })}>
                        {st(`tests.self.${p === 1 ? "full" : p === 0.5 ? "partial" : "none"}`)}
                      </Button>
                    ))}
                    {aiStatus.data?.ai === "available" ? (
                      <Button size="sm" variant="ai" leadingIcon={<Sparkles />} loading={evaluating === q.id} onClick={() => void aiEvaluate(q)}>
                        {st("tests.evaluateAi")}
                      </Button>
                    ) : null}
                  </div>
                )
              ) : null}
            </Card>
          );
        })}
      </section>
      {scheduling ? (
        <ScheduleSessionsDialog
          open
          onOpenChange={(o) => !o && setScheduling(false)}
          title={st("tests.planRevision")}
          proposals={proposals.map((p) => ({ title: st("tests.revisionTitle", { topic: p.topic }), date: p.date, startTime: null, minutes: p.minutes }))}
          links={{ assessmentId: quiz.assessment_id, subjectId: quiz.subject_id }}
        />
      ) : null}
    </div>
  );
}
