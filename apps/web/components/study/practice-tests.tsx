"use client";

import type { QuizAnswerRow, QuizRow } from "@syllo/database";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  ProgressBar,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  cn,
  useToast,
} from "@syllo/ui";
import { CalendarPlus, CheckCircle2, ClipboardList, Clock, Sparkles, Trash2, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRegion } from "@/components/app-session";
import { useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { attemptPercent } from "@/lib/study/prep";
import { apiErrorKey, STUDY_ROOT, useAiStatus, useAttempts, useQuiz, useQuizzes, useStudyApi } from "@/lib/study/queries";
import {
  answerToJson,
  knowledgeGaps,
  recommendRevision,
  rowToQuestion,
  scoreAnswer,
  scoreAttempt,
  type AnswerValue,
  type PracticeQuestion,
  type ScoredAnswer,
} from "@/lib/study/quiz";
import { deleteQuiz, saveAttemptResults, startAttempt, updateAnswerEvaluation, updateAttemptScore } from "@/lib/study/repo";
import { formatClock } from "@/lib/study/timer";
import { useST } from "@/lib/study/use-st";
import { addDays, localIsoDate } from "@/lib/time";
import { AiLabel, InfoNote, LoadingCards, SectionTitle, SubjectLabel } from "./common";
import { ScheduleSessionsDialog } from "./schedule-sessions-dialog";
import { TestConfig, type ExplanationMode, type TestSource } from "./test-config";
import { withContentKeys } from "@syllo/utils";

export function PracticeTests({
  quizId,
  explain,
  source,
  sourceTopics,
  onOpenQuiz,
  onCloseQuiz,
}: {
  quizId: string | null;
  explain: ExplanationMode;
  source: TestSource | null;
  sourceTopics: readonly string[];
  onOpenQuiz: (id: string, mode: ExplanationMode) => void;
  onCloseQuiz: () => void;
}) {
  const st = useST();
  const fmt = useFormat();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const quizzes = useQuizzes();
  const attempts = useAttempts();
  const subjects = useSubjects(true);
  const [removing, setRemoving] = useState<QuizRow | null>(null);

  if (quizId) return <TestRunner key={quizId} quizId={quizId} explain={explain} onClose={onCloseQuiz} />;

  const subjectById = new Map((subjects.data ?? []).map((s) => [s.id, s]));
  const attemptsByQuiz = new Map<string, typeof attempts.data>();
  for (const a of attempts.data ?? []) attemptsByQuiz.set(a.quiz_id, [...(attemptsByQuiz.get(a.quiz_id) ?? []), a]);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
      <section className="min-w-0 space-y-3">
        <SectionTitle>{st("tests.yourTests")}</SectionTitle>
        {quizzes.isPending ? (
          <LoadingCards count={2} />
        ) : (quizzes.data ?? []).length === 0 ? (
          <Card>
            <EmptyState size="sm" icon={<ClipboardList />} title={st("tests.emptyTitle")} description={st("tests.emptyBody")} />
          </Card>
        ) : (
          <ul className="space-y-2">
            {(quizzes.data ?? []).map((q) => {
              const list = (attemptsByQuiz.get(q.id) ?? []).filter((a) => a.completed_at);
              const percents = list.map(attemptPercent).filter((p): p is number => p !== null);
              const best = percents.length ? Math.max(...percents) : null;
              return (
                <li key={q.id}>
                  <Card className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{q.title}</p>
                      <p className="flex flex-wrap items-center gap-2 text-caption text-foreground-muted">
                        <SubjectLabel subject={q.subject_id ? subjectById.get(q.subject_id) : null} />
                        <span>· {fmt.date(q.created_at, "short")}</span>
                        {q.time_limit_seconds ? <span>· {st("tests.limitMinutes", { count: Math.round(q.time_limit_seconds / 60) })}</span> : null}
                        <span>· {st("tests.attempts", { count: list.length })}</span>
                        {best !== null ? <span>· {st("tests.best", { percent: Math.round(best) })}</span> : null}
                      </p>
                    </div>
                    {q.origin === "ai" ? <AiLabel /> : null}
                    <Button size="sm" variant="outline" onClick={() => onOpenQuiz(q.id, "immediate")}>
                      {st("tests.startImmediate")}
                    </Button>
                    <Button size="sm" onClick={() => onOpenQuiz(q.id, "delayed")}>
                      {st("tests.start")}
                    </Button>
                    <IconButton size="sm" label={st("common.actions.delete")} onClick={() => setRemoving(q)}>
                      <Trash2 />
                    </IconButton>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <aside>
        <Card className="space-y-3 p-5">
          <h2 className="text-body font-semibold">{source?.title ? st("tests.newFor", { title: source.title }) : st("tests.new")}</h2>
          <TestConfig key={JSON.stringify(source ?? {})} source={source ?? {}} defaultTopics={sourceTopics} onCreated={onOpenQuiz} />
        </Card>
      </aside>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title={st("tests.deleteTitle")}
        description={st("tests.deleteBody")}
        confirmLabel={st("common.actions.delete")}
        cancelLabel={st("common.actions.cancel")}
        onConfirm={async () => {
          if (removing) await deleteQuiz(db, removing.id);
          await invalidate(STUDY_ROOT);
          setRemoving(null);
        }}
      />
    </div>
  );
}

function AnswerInput({ q, value, onChange, disabled }: { q: PracticeQuestion; value: AnswerValue | undefined; onChange: (v: AnswerValue) => void; disabled: boolean }) {
  const st = useST();
  switch (q.type) {
    case "single_choice":
      return (
        <RadioGroup value={value?.kind === "choice" ? String(value.indexes[0] ?? "") : ""} onValueChange={(v) => onChange({ kind: "choice", indexes: [Number(v)] })} disabled={disabled} className="space-y-2">
          {withContentKeys(q.options).map(({ key, item: o }, i) => (
            <label key={key} className="flex items-center gap-3 rounded-control border border-border p-3 hover:bg-hover">
              <RadioGroupItem value={String(i)} /> <span>{o}</span>
            </label>
          ))}
        </RadioGroup>
      );
    case "multiple_choice": {
      const sel = new Set(value?.kind === "choice" ? value.indexes : []);
      return (
        <div className="space-y-2">
          <p className="text-caption text-foreground-muted">{st("tests.selectAll")}</p>
          {withContentKeys(q.options).map(({ key, item: o }, i) => (
            <label key={key} className="flex items-center gap-3 rounded-control border border-border p-3 hover:bg-hover">
              <Checkbox
                disabled={disabled}
                checked={sel.has(i)}
                onCheckedChange={(c) => {
                  const next = new Set(sel);
                  if (c) next.add(i);
                  else next.delete(i);
                  onChange({ kind: "choice", indexes: [...next].sort((a, b) => a - b) });
                }}
              />
              <span>{o}</span>
            </label>
          ))}
        </div>
      );
    }
    case "true_false":
      return (
        <div className="flex gap-2">
          {[true, false].map((b) => (
            <Button key={String(b)} type="button" disabled={disabled} variant={value?.kind === "boolean" && value.value === b ? "primary" : "outline"} onClick={() => onChange({ kind: "boolean", value: b })}>
              {b ? st("tests.true") : st("tests.false")}
            </Button>
          ))}
        </div>
      );
    case "short_answer":
      return <Input disabled={disabled} value={value?.kind === "text" ? value.text : ""} onChange={(e) => onChange({ kind: "text", text: e.target.value })} aria-label={st("tests.yourAnswer")} />;
    case "calculation":
      return (
        <div className="flex items-center gap-2">
          <Input disabled={disabled} inputMode="decimal" value={value?.kind === "number" ? value.text : ""} onChange={(e) => onChange({ kind: "number", text: e.target.value })} aria-label={st("tests.yourAnswer")} className="max-w-48" />
          {q.correct.kind === "number" && q.correct.unit ? <span className="text-small text-foreground-secondary">{q.correct.unit}</span> : null}
        </div>
      );
    case "matching": {
      const pairs = value?.kind === "matching" ? value.pairs : {};
      const lefts = q.correct.kind === "matching" ? q.correct.pairs.map((p) => p.left) : [];
      return (
        <div className="space-y-2">
          {lefts.map((left) => (
            <div key={left} className="grid grid-cols-2 items-center gap-3">
              <span className="text-small font-medium">{left}</span>
              <Select disabled={disabled} value={pairs[left] ?? ""} onValueChange={(v) => onChange({ kind: "matching", pairs: { ...pairs, [left]: v } })}>
                <SelectTrigger aria-label={left}>
                  <SelectValue placeholder={st("tests.choose")} />
                </SelectTrigger>
                <SelectContent>
                  {q.options.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      );
    }
    case "open":
    default:
      return <Textarea rows={5} disabled={disabled} value={value?.kind === "open" ? value.text : ""} onChange={(e) => onChange({ kind: "open", text: e.target.value })} aria-label={st("tests.yourAnswer")} />;
  }
}

function correctAnswerText(q: PracticeQuestion, st: (k: string, v?: Record<string, string | number>) => string): string {
  const c = q.correct;
  switch (c.kind) {
    case "choice":
      return c.indexes.map((i) => q.options[i]).filter(Boolean).join(", ");
    case "boolean":
      return c.value ? st("tests.true") : st("tests.false");
    case "text":
      return c.accepted.join(" / ");
    case "number":
      return `${c.value}${c.unit ? ` ${c.unit}` : ""}`;
    case "matching":
      return c.pairs.map((p) => `${p.left} → ${p.right}`).join("; ");
    case "open":
      return c.sampleAnswer ?? "";
  }
}

interface Evaluation {
  source: "ai" | "self";
  points: number;
  feedback?: string;
  missingPoints?: string[];
}

function TestRunner({ quizId, explain, onClose }: { quizId: string; explain: ExplanationMode; onClose: () => void }) {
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

function TestResults({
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
    if (row) await updateAnswerEvaluation(db, row.id, { is_correct: e.points >= 0.999, points_awarded: points }).catch(() => undefined);
    if (row) await updateAttemptScore(db, row.attempt_id, scoreAttempt(next).score).catch(() => undefined);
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

const pendingMax = (scored: readonly ScoredAnswer[]) => scored.filter((s) => s.pointsAwarded === null).reduce((a, s) => a + s.maxPoints, 0);

function answerText(q: PracticeQuestion, a: AnswerValue | undefined, st: (k: string) => string): string {
  if (!a) return "";
  switch (a.kind) {
    case "choice":
      return a.indexes.map((i) => q.options[i]).filter(Boolean).join(", ");
    case "boolean":
      return a.value ? st("tests.true") : st("tests.false");
    case "matching":
      return Object.entries(a.pairs)
        .filter(([, r]) => r)
        .map(([l, r]) => `${l} → ${r}`)
        .join("; ");
    default:
      return a.text;
  }
}
