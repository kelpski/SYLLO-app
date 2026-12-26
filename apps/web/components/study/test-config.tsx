"use client";

import { isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { useCanUseStudyHelp } from "@/lib/billing/status";
import { Button, Checkbox, Field, Input, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, useToast } from "@syllo/ui";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useInvalidate } from "@/lib/data/queries";
import { useLocale } from "@/lib/i18n/client";
import { apiErrorKey, isRequiresConfiguration, STUDY_ROOT, useAiStatus, useStudyApi } from "@/lib/study/queries";
import { QUESTION_TYPES, type QuestionTypeOption } from "@/lib/study/quiz";
import { useST } from "@/lib/study/use-st";
import { AiRequiresConfiguration, InfoNote } from "./common";

export type ExplanationMode = "immediate" | "delayed";

export interface TestSource {
  documentId?: string;
  taskId?: string;
  assessmentId?: string;
  subjectId?: string | null;
  title?: string;
}

/** Practice-test configuration → AI generation (saved as an AI-generated quiz). */
export function TestConfig({ source, defaultTopics = [], onCreated }: { source: TestSource; defaultTopics?: readonly string[]; onCreated: (quizId: string, mode: ExplanationMode) => void }) {
  const st = useST();
  const uiLocale = useLocale();
  const api = useStudyApi();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [needsPro, setNeedsPro] = useState(false);
  const hasPracticeTests = useCanUseStudyHelp("practice_tests");
  const status = useAiStatus();
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard" | "mixed">("mixed");
  const [topics, setTopics] = useState(defaultTopics.join(", "));
  const [types, setTypes] = useState<Set<QuestionTypeOption>>(new Set(QUESTION_TYPES));
  const [timeLimit, setTimeLimit] = useState<string>("");
  const [language, setLanguage] = useState<"lv" | "en">(uiLocale);
  const [mode, setMode] = useState<ExplanationMode>("delayed");
  const [loading, setLoading] = useState(false);
  const [configMissing, setConfigMissing] = useState(false);

  if (status.data?.ai === "requires_configuration" || configMissing) return <AiRequiresConfiguration />;

  const hasMaterial = Boolean(source.documentId || source.taskId || source.assessmentId);
  const topicList = topics
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 15);

  const submit = async () => {
    setLoading(true);
    try {
      const minutes = Number(timeLimit);
      const res = await api.post<{ quizId: string }>("/api/v1/study/quizzes/generate", {
        ...(source.documentId ? { documentId: source.documentId } : {}),
        ...(source.taskId ? { taskId: source.taskId } : {}),
        ...(source.assessmentId ? { assessmentId: source.assessmentId } : {}),
        ...(source.subjectId ? { subjectId: source.subjectId } : {}),
        ...(source.title ? { title: source.title } : {}),
        topics: topicList,
        questionCount: count,
        difficulty,
        types: [...types],
        timeLimitMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : null,
        locale: language,
      });
      await invalidate(STUDY_ROOT);
      onCreated(res.quizId, mode);
    } catch (e) {
      if (isRequiresConfiguration(e)) setConfigMissing(true);
      else if (isProRequired(e)) setNeedsPro(true);
      else toast({ title: st(apiErrorKey(e)), variant: "error" });
    } finally {
      setLoading(false);
    }
  };

  if (needsPro || hasPracticeTests === false) return <ProUpgradeCard feature="practiceTests" />;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={st("tests.questionCount")}>
          <Input type="number" min={1} max={30} value={count} onChange={(e) => setCount(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
        </Field>
        <Field label={st("tests.timeLimit")} hint={st("tests.timeLimitHint")}>
          <Input type="number" min={1} max={240} value={timeLimit} onChange={(e) => setTimeLimit(e.target.value)} placeholder={st("tests.noLimit")} />
        </Field>
        <Field label={st("tests.difficulty")} className="sm:col-span-2">
          {() => (
            <SegmentedControl
              aria-label={st("tests.difficulty")}
              value={difficulty}
              onValueChange={setDifficulty}
              options={(["easy", "medium", "hard", "mixed"] as const).map((d) => ({ value: d, label: st(`difficulty.${d}`) }))}
              size="sm"
            />
          )}
        </Field>
        <Field label={st("tests.topics")} hint={hasMaterial ? st("tests.topicsOptional") : st("tests.topicsRequired")} className="sm:col-span-2">
          <Input value={topics} onChange={(e) => setTopics(e.target.value)} placeholder={st("tests.topicsPlaceholder")} />
        </Field>
        <Field label={st("tests.language")}>
          {(p) => (
            <Select value={language} onValueChange={(v) => setLanguage(v as "lv" | "en")}>
              <SelectTrigger id={p.id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lv">Latviešu</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={st("tests.explanations")}>
          {() => (
            <SegmentedControl
              aria-label={st("tests.explanations")}
              value={mode}
              onValueChange={setMode}
              options={[
                { value: "immediate", label: st("tests.explainImmediate") },
                { value: "delayed", label: st("tests.explainDelayed") },
              ]}
              size="sm"
            />
          )}
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-small font-medium">{st("tests.questionTypes")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {QUESTION_TYPES.map((qt) => (
            <label key={qt} className="flex items-center gap-2 text-small">
              <Checkbox
                checked={types.has(qt)}
                onCheckedChange={(v) =>
                  setTypes((cur) => {
                    const next = new Set(cur);
                    if (v) next.add(qt);
                    else if (next.size > 1) next.delete(qt);
                    return next;
                  })
                }
              />
              {st(`tests.types.${qt}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <InfoNote>{st("tests.aiNote")}</InfoNote>
      <Button variant="ai" leadingIcon={<Sparkles />} loading={loading} loadingText={st("tests.generating")} disabled={!hasMaterial && topicList.length === 0} onClick={submit}>
        {st("tests.generate")}
      </Button>
    </div>
  );
}
