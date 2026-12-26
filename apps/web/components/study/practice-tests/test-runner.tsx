"use client";

import type { QuizAnswerRow } from "@syllo/database";
import { Badge, Button, Card, EmptyState, ProgressBar, Skeleton, cn, useToast } from "@syllo/ui";
import { Clock } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { STUDY_ROOT, useQuiz } from "@/lib/study/queries";
import { answerToJson, rowToQuestion, scoreAnswer, scoreAttempt, type AnswerValue, type ScoredAnswer } from "@/lib/study/quiz";
import { saveAttemptResults, startAttempt } from "@/lib/study/repo";
import { formatClock } from "@/lib/study/timer";
import { useST } from "@/lib/study/use-st";
import { AiLabel, InfoNote } from "../common";
import type { ExplanationMode } from "../test-config";
import { AnswerInput } from "./answer-input";
import { correctAnswerText } from "./answer-text";
import { TestResults } from "./test-results";

export function TestRunner({ quizId, explain, onClose }: { quizId: string; explain: ExplanationMode; onClose: () => void }) {
  const st = useST();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const data = useQuiz(quizId);
  const [attempt, setAttempt] = useState<{ id: string; startedAt: Date } | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState<{ scored: ScoredAnswer[]; rows: QuizAnswerRow[]; completedAt: Date } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);

  const questions = useMemo(() => (data.data?.questions ?? []).map(rowToQuestion), [data.data]);
  const quiz = data.data?.quiz ?? null;
  const limitMs = quiz?.time_limit_seconds ? quiz.time_limit_seconds * 1000 : null;
  const remaining = attempt && limitMs ? Math.max(0, attempt.startedAt.getTime() + limitMs - nowMs) : null;

  useEffect(() => {
    if (!attempt || finished) return;
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [attempt, finished]);

  const submit = async () => {
    if (!attempt || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    const completedAt = new Date();
    const scored = questions.map((q) => scoreAnswer(q, answers[q.id]));
    const total = scoreAttempt(scored);
    try {
      const res = await saveAttemptResults(
        db,
        { id: attempt.id, startedAt: attempt.startedAt, completedAt, score: total.score, maxScore: total.maxScore },
        scored.map((s) => ({ question_id: s.questionId, answer: answerToJson(answers[s.questionId]), is_correct: s.isCorrect, points_awarded: s.pointsAwarded })),
      );
      setFinished({ scored, rows: res.answers, completedAt });
      await invalidate(STUDY_ROOT);
    } catch {
      submittedRef.current = false;
      toast({ title: st("errors.server.description"), variant: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  // Time limit: submit automatically when it runs out (computed from timestamps).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- time limit reached: submit once
    if (remaining === 0 && attempt && !finished) void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit reads the latest answers
  }, [remaining === 0]);

  if (data.isPending) return <Skeleton className="h-96 rounded-card" />;
  if (!quiz || questions.length === 0) {
    return (
      <Card>
        <EmptyState size="sm" title={st("tests.notFound")} actions={<Button onClick={onClose}>{st("common.actions.back")}</Button>} />
      </Card>
    );
  }

  if (finished) return <TestResults quiz={quiz} questions={questions} answers={answers} initial={finished} onClose={onClose} />;

  if (!attempt) {
    return (
      <Card className="mx-auto max-w-xl space-y-4 p-8">
        <div className="flex items-center gap-2">
          <h2 className="text-h3 font-semibold">{quiz.title}</h2>
          {quiz.origin === "ai" ? <AiLabel /> : null}
        </div>
        <ul className="space-y-1 text-small text-foreground-secondary">
          <li>{st("tests.questionsCount", { count: questions.length })}</li>
          <li>{limitMs ? st("tests.limitMinutes", { count: Math.round(limitMs / 60000) }) : st("tests.noLimit")}</li>
          <li>{explain === "immediate" ? st("tests.explainImmediateHint") : st("tests.explainDelayedHint")}</li>
        </ul>
        {quiz.origin === "ai" ? <InfoNote>{st("tests.aiCheck")}</InfoNote> : null}
        <div className="flex gap-2">
          <Button
            onClick={async () => {
              const startedAt = new Date();
              try {
                const a = await startAttempt(db, quiz.id, startedAt);
                setAttempt({ id: a.id, startedAt: new Date(a.started_at) });
                setNowMs(Date.now());
              } catch {
                toast({ title: st("errors.server.description"), variant: "error" });
              }
            }}
          >
            {st("tests.begin")}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {st("common.actions.back")}
          </Button>
        </div>
      </Card>
    );
  }

  const q = questions[index]!;
  const isChecked = checked.has(q.id);
  const scoredNow = isChecked ? scoreAnswer(q, answers[q.id]) : null;
  const answeredCount = questions.filter((x) => answers[x.id]).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-small font-medium">{st("study.quizzes.question", { current: index + 1, total: questions.length })}</span>
        <ProgressBar className="min-w-32 flex-1" value={answeredCount} max={questions.length} label={st("tests.progress")} />
        {remaining !== null ? (
          <Badge variant={remaining < 60_000 ? "urgent" : "neutral"} size="md" aria-live={remaining < 60_000 ? "polite" : "off"}>
            <Clock /> {formatClock(remaining)}
          </Badge>
        ) : null}
      </div>
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <Badge variant="outline">{st(`tests.dbTypes.${q.type}`)}</Badge>
          {q.meta.topic ? <Badge variant="neutral">{q.meta.topic}</Badge> : null}
          {q.meta.difficulty ? <Badge variant="neutral">{st(`difficulty.${q.meta.difficulty}`)}</Badge> : null}
        </div>
        <p className="whitespace-pre-wrap text-body-lg font-medium">{q.prompt}</p>
        <AnswerInput q={q} value={answers[q.id]} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} disabled={isChecked} />
        {explain === "immediate" && isChecked ? (
          <div className={cn("space-y-1 rounded-control p-3 text-small", scoredNow?.isCorrect ? "bg-success-soft" : scoredNow?.isCorrect === false ? "bg-urgent-soft" : "bg-background-secondary")}>
            <p className="font-medium">
              {scoredNow?.isCorrect === null ? st("tests.openPending") : scoredNow?.isCorrect ? st("study.quizzes.correct") : st("study.quizzes.incorrect")}
            </p>
            {scoredNow?.isCorrect !== true ? <p>{st("tests.correctAnswer", { answer: correctAnswerText(q, st) })}</p> : null}
            {q.explanation ? <p className="text-foreground-secondary">{q.explanation}</p> : null}
            {q.correct.kind === "number" && q.correct.workedSolution ? <p className="whitespace-pre-wrap text-foreground-secondary">{q.correct.workedSolution}</p> : null}
          </div>
        ) : null}
      </Card>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
          {st("common.actions.back")}
        </Button>
        {explain === "immediate" && !isChecked ? (
          <Button variant="outline" disabled={!answers[q.id]} onClick={() => setChecked((c) => new Set(c).add(q.id))}>
            {st("study.quizzes.check")}
          </Button>
        ) : null}
        <div className="ml-auto flex gap-2">
          {index < questions.length - 1 ? <Button onClick={() => setIndex((i) => i + 1)}>{st("common.actions.next")}</Button> : null}
          <Button variant={index === questions.length - 1 ? "primary" : "outline"} loading={submitting} onClick={submit}>
            {st("tests.finish")}
          </Button>
        </div>
      </div>
      <nav className="flex flex-wrap gap-1" aria-label={st("tests.questions")}>
        {questions.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setIndex(i)}
            className={cn("size-8 rounded-control border text-caption", i === index ? "border-primary bg-primary-soft" : answers[x.id] ? "border-border bg-background-secondary" : "border-border")}
            aria-current={i === index ? "step" : undefined}
          >
            {i + 1}
          </button>
        ))}
      </nav>
    </div>
  );
}
