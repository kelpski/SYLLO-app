"use client";

import { AlertTriangle, CheckCircle2, ClipboardPaste, FileText, History, ImageUp, Info, ShieldCheck, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { TASK_TYPES, type TaskType } from "@syllo/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
  DateInput,
  EmptyState,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  Textarea,
  TimeInput,
  cn,
  useToast,
} from "@syllo/ui";
import { isAiLimitReached, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { api, apiErrorInfo } from "@/lib/api/client";
import { DIRECT_UPLOAD_THRESHOLD_BYTES, uploadDirect } from "@/lib/api/direct-upload";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useInvalidate, useQuery, useSubjects, useTask } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { withContentKeys } from "@syllo/utils";

type Kind = "screenshot" | "photo" | "pdf" | "timetable" | "text";

interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}
interface Batch {
  id: string;
  kind: string;
  status: string;
  retain_upload: boolean;
  extracted: { warnings?: MessageRef[]; notices?: MessageRef[]; source?: "ai" | "lexicon"; containsInstructionsToAi?: boolean } | null;
}
interface Candidate {
  id: string;
  position: number;
  status: string;
  title: string | null;
  subject_id: string | null;
  subject_name: string | null;
  task_type: TaskType | null;
  due_date: string | null;
  due_time: string | null;
  estimated_minutes: number | null;
  original_instructions: string | null;
  confidence: number | null;
  field_confidence: { uncertain?: string[]; kind?: string } | null;
  duplicate_of_task_id: string | null;
  duplicate_score: number | null;
  missing_fields: string[];
  selected: boolean;
  confirmed_task_id: string | null;
}
interface Draft {
  selected: boolean;
  title: string;
  subjectId: string | null;
  taskType: TaskType;
  dueDate: string;
  dueTime: string;
  estimatedMinutes: string;
  duplicate: "skip" | "merge" | "keepBoth" | null;
}
interface ImportHistoryItem {
  id: string;
  kind: string;
  status: string;
  title: string | null;
  candidate_count: number | null;
  created_at: string;
}

const NONE = "__none";
const FILE_KINDS: Exclude<Kind, "text">[] = ["screenshot", "photo", "pdf", "timetable"];
const ACCEPT: Record<Exclude<Kind, "text">, string> = {
  screenshot: "image/png,image/jpeg,image/webp,image/heic",
  photo: "image/png,image/jpeg,image/webp,image/heic",
  timetable: "image/png,image/jpeg,image/webp,image/heic",
  pdf: "application/pdf",
};

function toDraft(c: Candidate): Draft {
  return {
    selected: c.selected,
    title: c.title ?? "",
    subjectId: c.subject_id,
    taskType: c.task_type && (TASK_TYPES as readonly string[]).includes(c.task_type) ? c.task_type : "homework",
    dueDate: c.due_date ?? "",
    dueTime: c.due_time?.slice(0, 5) ?? "",
    estimatedMinutes: c.estimated_minutes ? String(c.estimated_minutes) : "",
    duplicate: c.duplicate_of_task_id ? "skip" : null,
  };
}

function confidenceLevel(c: number | null): "high" | "medium" | "low" {
  if (c === null) return "low";
  return c >= 0.8 ? "high" : c >= 0.55 ? "medium" : "low";
}

/** Smart Import: upload or paste → review every extracted item → confirm. Nothing is saved before confirming. */
export function SmartImport({ aiConfigured }: { aiConfigured: boolean }) {
  const t = useT();
  const f = useFormat();
  const router = useRouter();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const subjects = useSubjects();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<"file" | "text">(aiConfigured ? "file" : "text");
  const [kind, setKind] = useState<Exclude<Kind, "text">>(aiConfigured ? "screenshot" : "pdf");
  const [files, setFiles] = useState<File[]>([]);
  const db = useSupabase();
  const [text, setText] = useState("");
  const [retain, setRetain] = useState(false);
  const [phase, setPhase] = useState<"input" | "processing" | "review" | "done">("input");
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ created: string[]; merged: string[] } | null>(null);

  const history = useQuery({ queryKey: ["imports"], queryFn: () => api.get<{ imports: ImportHistoryItem[] }>("/api/v1/imports?limit=10") });

  const errorText = (e: unknown) => {
    const info = apiErrorInfo(e);
    const key = info.details?.messageKey as string | undefined;
    const params = (info.details?.params as Record<string, string | number> | undefined) ?? {};
    return key && t(key, params) !== key ? t(key, params) : t(info.messageKey);
  };

  const load = (res: { batch: Batch; candidates: Candidate[] }) => {
    setBatch(res.batch);
    const pending = res.candidates.filter((c) => c.status === "pending");
    setCandidates(pending);
    setDrafts(Object.fromEntries(pending.map((c) => [c.id, toDraft(c)])));
    setPhase(res.batch.status === "confirmed" ? "done" : "review");
    if (res.batch.status === "confirmed") setResult({ created: res.candidates.filter((c) => c.status === "confirmed").map((c) => c.confirmed_task_id!), merged: res.candidates.filter((c) => c.status === "merged").map((c) => c.confirmed_task_id!) });
  };

  const start = async () => {
    setError(null);
    setPhase("processing");
    try {
      let res: { batch: Batch; candidates: Candidate[] };
      if (mode === "text") {
        res = await api.post("/api/v1/imports", { kind: "text", text });
      } else if (files.reduce((n, f) => n + f.size, 0) > DIRECT_UPLOAD_THRESHOLD_BYTES) {
        // Large selections go straight to private storage; the server re-checks every file.
        const storagePaths = await Promise.all(files.map((f) => uploadDirect(db, f, "import")));
        res = await api.post("/api/v1/imports", { kind, storagePaths, fileNames: files.map((f) => f.name), retainUpload: retain });
      } else {
        const form = new FormData();
        form.set("kind", kind);
        form.set("retainUpload", String(retain));
        for (const file of files) form.append("files[]", file);
        res = await api.postForm("/api/v1/imports", form);
      }
      load(res);
      void invalidate("imports");
    } catch (e) {
      if (isAiLimitReached(e)) setLimitReached(true);
      else setError(errorText(e));
      setPhase("input");
    }
  };

  const setDraft = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id]!, ...patch } }));

  const confirm = async () => {
    if (!batch) return;
    setConfirming(true);
    try {
      const payload = candidates.map((c) => {
        const d = drafts[c.id]!;
        const selected = d.selected && d.duplicate !== "skip";
        return {
          id: c.id,
          selected,
          ...(selected && d.duplicate === "merge" && c.duplicate_of_task_id ? { mergeIntoTaskId: c.duplicate_of_task_id } : {}),
          edits: {
            title: d.title.trim() || c.title || "—",
            subjectId: d.subjectId,
            taskType: d.taskType,
            dueDate: d.dueDate || null,
            dueTime: d.dueDate && d.dueTime ? d.dueTime : null,
            estimatedMinutes: d.estimatedMinutes ? Math.min(1440, Math.max(1, Math.round(Number(d.estimatedMinutes)))) : null,
          },
        };
      });
      const res = await api.post<{ created: string[]; merged: string[] }>(`/api/v1/imports/${batch.id}/confirm`, { candidates: payload });
      setResult(res);
      setPhase("done");
      await invalidate("tasks", "task", "calendar", "planning", "imports");
      toast({ title: t("import.review.success", { count: res.created.length + res.merged.length }), variant: "success" });
    } catch (e) {
      toast({ title: errorText(e), variant: "error" });
    } finally {
      setConfirming(false);
    }
  };

  const cancel = async () => {
    if (batch) {
      try {
        await api.delete(`/api/v1/imports/${batch.id}`);
      } catch (e) {
        toast({ title: errorText(e), variant: "error" });
      }
    }
    reset();
    void invalidate("imports");
  };

  const reset = () => {
    setPhase("input");
    setBatch(null);
    setCandidates([]);
    setDrafts({});
    setFiles([]);
    setText("");
    setResult(null);
    setError(null);
  };

  const selectedCount = candidates.filter((c) => drafts[c.id]?.selected && drafts[c.id]?.duplicate !== "skip").length;

  // ── input ─────────────────────────────────────────────────────────────────
  if (phase === "input" || phase === "processing") {
    return (
      <div className="mx-auto grid max-w-[1200px] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="smart-import">
        <div className="space-y-6">
          <div>
            <h1 className="text-h2">{t("import.title")}</h1>
            <p className="text-body text-foreground-secondary">{t("import.subtitle")}</p>
          </div>
          <Card padding="lg" className="space-y-5">
            <SegmentedControl<"file" | "text">
              aria-label={t("import.title")}
              value={mode}
              onValueChange={setMode}
              options={[
                { value: "file", label: t("importWeb.upload"), icon: <ImageUp className="size-4" /> },
                { value: "text", label: t("import.upload.pasteText"), icon: <ClipboardPaste className="size-4" /> },
              ]}
            />
            {mode === "file" ? (
              (
                <>
                  {!aiConfigured ? (
                    <p role="status" className="flex items-start gap-2 rounded-[12px] bg-warning-soft px-3 py-2 text-small text-warning-text">
                      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" /> {t("importWeb.filesNeedAi")}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("importWeb.whatKind")}>
                    {(aiConfigured ? FILE_KINDS : (["pdf"] as const)).map((k) => (
                      <Button key={k} size="sm" role="radio" aria-checked={kind === k} variant={kind === k ? "primary" : "secondary"} onClick={() => { setKind(k); setFiles([]); }}>
                        {t(`import.sources.${k}`)}
                      </Button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      setFiles(Array.from(e.dataTransfer.files).slice(0, 10));
                    }}
                    className="flex w-full flex-col items-center gap-2 rounded-[16px] border-2 border-dashed border-border-strong px-6 py-10 text-center hover:border-primary hover:bg-primary-soft/30"
                  >
                    <Upload aria-hidden className="size-7 text-foreground-muted" />
                    <span className="text-body font-medium">{t("import.upload.dropzone")}</span>
                    <span className="text-caption text-foreground-muted">{t("import.upload.limits")}</span>
                  </button>
                  <input ref={fileRef} type="file" hidden multiple={kind !== "pdf"} accept={ACCEPT[kind]} onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 10))} />
                  {files.length ? (
                    <ul className="flex flex-wrap gap-2">
                      {files.map((file, i) => (
                        <li key={`${file.name}-${i}`}>
                          <Badge variant="outline" size="md">
                            <FileText /> <span className="max-w-48 truncate">{file.name}</span> · {Math.max(1, Math.round(file.size / 1024))} KB
                            <button type="button" aria-label={t("common.actions.remove")} onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}>
                              <X className="size-3" />
                            </button>
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <label className="flex items-center gap-2 text-small">
                    <Switch checked={retain} onCheckedChange={setRetain} />
                    {t("importWeb.retain")}
                  </label>
                </>
              )
            ) : (
              <>
                <Textarea rows={9} value={text} maxLength={50_000} placeholder={t("import.upload.textPlaceholder")} onChange={(e) => setText(e.target.value)} aria-label={t("import.upload.pasteText")} />
                {!aiConfigured ? <p className="text-caption text-foreground-muted">{t("import.notices.basicMode")}</p> : null}
              </>
            )}
            {limitReached ? <ProUpgradeCard feature="imports" limit /> : null}
            {error ? (
              <p role="alert" className="rounded-[12px] bg-urgent-soft px-3 py-2 text-small text-urgent-text">
                {error}
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-start gap-2 text-caption text-foreground-muted">
                <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t("importWeb.privacy")}
              </p>
              <Button
                variant="ai"
                loading={phase === "processing"}
                loadingText={t("import.processing.extracting")}
                disabled={mode === "text" ? !text.trim() : files.length === 0}
                onClick={() => void start()}
              >
                {t("importWeb.extract")}
              </Button>
            </div>
          </Card>
          <p className="text-caption text-foreground-muted">{t("import.eklaseUnavailable")}</p>
        </div>

        <Card>
          <CardHeader>
            <h2 className="flex items-center gap-2 text-h4 text-foreground">
              <History aria-hidden className="size-4 text-foreground-muted" /> {t("importWeb.history")}
            </h2>
          </CardHeader>
          <CardContent>
            {history.isPending ? (
              <Skeleton className="h-20" />
            ) : (history.data?.imports ?? []).length === 0 ? (
              <p className="text-small text-foreground-muted">{t("importWeb.noHistory")}</p>
            ) : (
              <ul className="space-y-2">
                {history.data!.imports.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      disabled={h.status !== "review"}
                      onClick={() => void api.get<{ batch: Batch; candidates: Candidate[] }>(`/api/v1/imports/${h.id}`).then(load).catch((e: unknown) => setError(errorText(e)))}
                      className="w-full rounded-[10px] px-2 py-1.5 text-left enabled:hover:bg-hover"
                    >
                      <span className="block truncate text-small font-medium">{h.title || t(`import.sources.${h.kind}`)}</span>
                      <span className="block text-caption text-foreground-muted">
                        {f.date(h.created_at, "short")} · {t(`importWeb.status.${h.status}`)}
                        {h.candidate_count ? ` · ${t("import.review.found", { count: h.candidate_count })}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── done ──────────────────────────────────────────────────────────────────
  if (phase === "done") {
    const count = (result?.created.length ?? 0) + (result?.merged.length ?? 0);
    return (
      <Card padding="lg" className="mx-auto max-w-xl space-y-4 text-center" data-testid="import-done">
        <CheckCircle2 aria-hidden className="mx-auto size-10 text-success-text" />
        <p className="text-h3">{t("import.review.success", { count })}</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => router.push("/assignments")}>{t("importWeb.viewTasks")}</Button>
          <Button variant="outline" onClick={reset}>
            {t("importWeb.importMore")}
          </Button>
        </div>
      </Card>
    );
  }

  // ── review ────────────────────────────────────────────────────────────────
  const notices = [...(batch?.extracted?.notices ?? []), ...(batch?.extracted?.warnings ?? [])];
  return (
    <div className="mx-auto max-w-[1000px] space-y-5" data-testid="import-review">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-h2">{t("import.review.title")}</h1>
          <p className="text-body text-foreground-secondary">{t("import.review.subtitle")}</p>
        </div>
        <Badge variant={batch?.extracted?.source === "ai" ? "ai" : "neutral"} size="md">
          {batch?.extracted?.source === "ai" ? t("importWeb.readByAi") : t("importWeb.readBasic")}
        </Badge>
      </div>

      {notices.length || batch?.extracted?.containsInstructionsToAi ? (
        <div role="status" className="space-y-1 rounded-[14px] border border-border bg-background-secondary px-4 py-3 text-small">
          {batch?.extracted?.containsInstructionsToAi ? <p className="flex gap-2"><Info aria-hidden className="mt-0.5 size-4 shrink-0" /> {t("import.notices.instructionsIgnored")}</p> : null}
          {withContentKeys(notices, (n) => t(n.key, n.params)).map(({ key, item: n }) => (
            <p key={key} className="flex gap-2">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" /> {t(n.key, n.params)}
            </p>
          ))}
        </div>
      ) : null}

      {candidates.length === 0 ? (
        <EmptyState icon={<FileText />} title={t("import.processing.nothingFound")} description={t("import.notices.nothingFound")} actions={<Button variant="outline" onClick={() => void cancel()}>{t("common.actions.back")}</Button>} />
      ) : (
        <>
          <div className="flex items-center justify-between text-small">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={selectedCount === candidates.length ? true : selectedCount === 0 ? false : "indeterminate"}
                onCheckedChange={(c) => setDrafts((d) => Object.fromEntries(Object.entries(d).map(([id, v]) => [id, { ...v, selected: c === true }])))}
              />
              {t("import.review.found", { count: candidates.length })}
            </label>
            <span className="text-foreground-muted">{t("importWeb.selected", { count: selectedCount })}</span>
          </div>
          <ul className="space-y-3">
            {candidates.map((c) => (
              <CandidateCard key={c.id} c={c} d={drafts[c.id]!} subjects={subjects.data ?? []} onChange={(p) => setDraft(c.id, p)} />
            ))}
          </ul>
        </>
      )}

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 p-3 backdrop-blur">
        <p className="flex items-start gap-2 text-caption text-foreground-muted">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" /> {t("importWeb.othersInfo")}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void cancel()}>
            {t("import.review.cancel")}
          </Button>
          <Button variant="ai" loading={confirming} disabled={selectedCount === 0} onClick={() => void confirm()}>
            {t("importWeb.confirmCount", { count: selectedCount })}
          </Button>
        </div>
      </div>
    </div>
  );
}

function CandidateCard({ c, d, subjects, onChange }: { c: Candidate; d: Draft; subjects: Array<{ id: string; name: string }>; onChange: (p: Partial<Draft>) => void }) {
  const t = useT();
  const [showOriginal, setShowOriginal] = useState(false);
  const duplicate = useTask(c.duplicate_of_task_id);
  const level = confidenceLevel(c.confidence);
  const uncertain = new Set(c.field_confidence?.uncertain ?? []);
  const missing = c.missing_fields ?? [];
  const flag = (field: string) => uncertain.has(field) || missing.includes(field);
  const off = !d.selected || d.duplicate === "skip";
  return (
    <li>
      <Card padding="md" className={cn("space-y-3", off && "opacity-60")} data-testid="import-candidate">
        <div className="flex items-start gap-3">
          <Checkbox className="mt-2" checked={d.selected} aria-label={t("import.review.include")} onCheckedChange={(v) => onChange({ selected: v === true })} />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input value={d.title} maxLength={300} onChange={(e) => onChange({ title: e.target.value })} aria-label={t("tasks.fields.title")} className={cn("min-w-64 flex-1 font-medium", flag("title") && "border-warning")} />
              <Badge variant={level === "high" ? "success" : level === "medium" ? "warning" : "urgent"}>
                {t(`import.review.confidence.${level}`)}
              </Badge>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_5rem]">
              <Select value={d.subjectId ?? NONE} onValueChange={(v) => onChange({ subjectId: v === NONE ? null : v })}>
                <SelectTrigger aria-label={t("tasks.fields.subject")} className={cn(flag("subject") && "border-warning")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{c.subject_name ? t("importWeb.unmatchedSubject", { name: c.subject_name }) : t("tasks.fields.noSubject")}</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={d.taskType} onValueChange={(v) => onChange({ taskType: v as TaskType })}>
                <SelectTrigger aria-label={t("tasks.fields.type")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`tasks.types.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <DateInput value={d.dueDate} onValueChange={(v) => onChange({ dueDate: v })} aria-label={t("tasks.fields.dueDate")} className={cn(flag("dueDate") && "border-warning")} />
              <TimeInput value={d.dueTime} onValueChange={(v) => onChange({ dueTime: v })} aria-label={t("tasks.fields.dueTime")} />
              <Input value={d.estimatedMinutes} inputMode="numeric" placeholder={t("importWeb.minutes")} aria-label={t("tasks.fields.estimatedDuration")} onChange={(e) => onChange({ estimatedMinutes: e.target.value.replace(/\D/g, "").slice(0, 4) })} />
            </div>
            {missing.length ? (
              <p className="flex items-center gap-1.5 text-caption text-warning-text">
                <AlertTriangle aria-hidden className="size-3.5" />
                {t("import.review.missingInfo")}: {missing.map((m) => t(`import.review.missing.${m}`)).join(", ")}
              </p>
            ) : null}
            {c.duplicate_of_task_id ? (
              <div className="space-y-2 rounded-[12px] border border-warning/40 bg-warning-soft px-3 py-2 text-small text-warning-text" data-testid="duplicate-warning">
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle aria-hidden className="size-4" />
                  {t("import.review.duplicateWarning")}
                  {duplicate.data ? (
                    <Link href={`/assignments?task=${c.duplicate_of_task_id}`} className="underline">
                      “{duplicate.data.title}”
                    </Link>
                  ) : null}
                </p>
                <SegmentedControl<"skip" | "merge" | "keepBoth">
                  size="sm"
                  aria-label={t("import.review.duplicateWarning")}
                  value={d.duplicate ?? "skip"}
                  onValueChange={(v) => onChange({ duplicate: v, selected: v === "skip" ? d.selected : true })}
                  options={(["skip", "merge", "keepBoth"] as const).map((v) => ({ value: v, label: t(`import.review.duplicateActions.${v}`) }))}
                />
              </div>
            ) : null}
            {c.original_instructions ? (
              <div>
                <button type="button" className="text-caption font-medium text-primary-text hover:underline" onClick={() => setShowOriginal((s) => !s)} aria-expanded={showOriginal}>
                  {t("import.review.originalText")}
                </button>
                {showOriginal ? <blockquote className="mt-1 whitespace-pre-wrap rounded-[10px] bg-background-secondary px-3 py-2 text-small">{c.original_instructions}</blockquote> : null}
              </div>
            ) : null}
          </div>
        </div>
      </Card>
    </li>
  );
}
