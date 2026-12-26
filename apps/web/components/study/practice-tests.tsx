"use client";

import type { QuizRow } from "@syllo/database";
import { Button, Card, ConfirmDialog, EmptyState, IconButton } from "@syllo/ui";
import { ClipboardList, Trash2 } from "lucide-react";
import { useState } from "react";
import { useInvalidate, useSubjects } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { attemptPercent } from "@/lib/study/prep";
import { STUDY_ROOT, useAttempts, useQuizzes } from "@/lib/study/queries";
import { deleteQuiz } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { AiLabel, LoadingCards, SectionTitle, SubjectLabel } from "./common";
import { TestRunner } from "./practice-tests/test-runner";
import { TestConfig, type ExplanationMode, type TestSource } from "./test-config";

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
