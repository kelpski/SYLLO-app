"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@syllo/ui";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { PageHeader } from "@/components/page-header";
import { useTask } from "@/lib/data/queries";
import type { PrepTarget } from "@/lib/study/prep";
import { useST } from "@/lib/study/use-st";
import { FlashcardsView } from "./flashcards-view";
import { PracticeTests } from "./practice-tests";
import { PrepOverview } from "./prep-overview";
import type { ExplanationMode, TestSource } from "./test-config";

type Tab = "overview" | "flashcards" | "tests";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidParam = (v: string | null) => (v && UUID.test(v) ? v : null);

/**
 * Exam preparation hub. Deep links:
 *  ?deckId=<deck>               → flashcards tab with that deck
 *  ?taskId=<task>               → practice-test configuration for that assignment/test
 *  ?assessmentId=<assessment>   → practice-test configuration for that assessment
 *  ?quizId=<quiz>&explain=…     → take a practice test
 */
export function ExamPrepHub() {
  const st = useST();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const deckId = uuidParam(params.get("deckId"));
  const taskId = uuidParam(params.get("taskId"));
  const assessmentId = uuidParam(params.get("assessmentId"));
  const quizId = uuidParam(params.get("quizId"));
  const explain: ExplanationMode = params.get("explain") === "immediate" ? "immediate" : "delayed";
  const requested = params.get("tab");
  const tab: Tab = requested === "flashcards" || requested === "tests" || requested === "overview" ? requested : deckId ? "flashcards" : taskId || quizId || assessmentId ? "tests" : "overview";
  const task = useTask(taskId);

  const navigate = useCallback(
    (next: Record<string, string | null>) => {
      const sp = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(next)) {
        if (v === null) sp.delete(k);
        else sp.set(k, v);
      }
      router.push(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const source: TestSource | null = useMemo(() => {
    if (taskId && task.data) return { taskId, subjectId: task.data.subject_id, title: task.data.title };
    if (assessmentId) return { assessmentId };
    return null;
  }, [taskId, task.data, assessmentId]);

  const openPracticeFor = (t: PrepTarget) => {
    if (t.task) navigate({ tab: "tests", taskId: t.task.id, assessmentId: null, quizId: null });
    else navigate({ tab: "tests", assessmentId: t.assessmentId, taskId: null, quizId: null });
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title={st("prep.title")} description={st("prep.subtitle")} />
      <Tabs value={tab} onValueChange={(v) => navigate({ tab: v, quizId: null })}>
        <TabsList>
          <TabsTrigger value="overview">{st("prep.tabs.overview")}</TabsTrigger>
          <TabsTrigger value="flashcards">{st("prep.tabs.flashcards")}</TabsTrigger>
          <TabsTrigger value="tests">{st("prep.tabs.tests")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-6">
          <PrepOverview onPracticeTest={openPracticeFor} />
        </TabsContent>
        <TabsContent value="flashcards" className="mt-6">
          <FlashcardsView deckId={deckId} onSelectDeck={(id) => navigate({ tab: "flashcards", deckId: id })} />
        </TabsContent>
        <TabsContent value="tests" className="mt-6">
          <PracticeTests
            quizId={quizId}
            explain={explain}
            source={source}
            sourceTopics={[]}
            onOpenQuiz={(id, mode) => navigate({ tab: "tests", quizId: id, explain: mode })}
            onCloseQuiz={() => navigate({ quizId: null, explain: null })}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
