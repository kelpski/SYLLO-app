"use client";

import { softDeleteDocument, updateDocument } from "@syllo/database";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@syllo/ui";
import { ArrowLeft, Download, FileText, Link2, RefreshCw, Trash2, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { errorKey, useInvalidate, useSubjects, useTasks } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale } from "@/lib/i18n/client";
import { pageNumbersOf } from "@/lib/study/chunking";
import { formatBytes, MATERIAL_TYPES, materialTypeOf, parseTags, userTags, withMaterialType, type MaterialType } from "@/lib/study/files";
import { STUDY_ROOT, useChunks, useDocument, useDocuments, useDocumentTaskLinks, useFolders, useStudyApi } from "@/lib/study/queries";
import { linkDocumentToTask, signedDocumentUrl, unlinkDocumentFromTask } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { AiRequiresConfiguration, NONE, QueryError, SubjectLabel, SubjectSelect } from "./common";
import { AskPanel, SummaryPanel, parseStoredSummary } from "./document-ai-panel";
import { FlashcardGenerator } from "./flashcard-generator";
import { StatusBadge } from "./materials-library";
import { PdfViewer } from "./pdf-viewer";
import { TestConfig } from "./test-config";

type Panel = "ask" | "summary" | "generate" | "details";

export function DocumentWorkspace({ id }: { id: string }) {
  const st = useST();
  const db = useSupabase();
  const api = useStudyApi();
  const router = useRouter();
  const params = useSearchParams();
  const fmt = useFormat();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const doc = useDocument(id);
  const chunks = useChunks(id, doc.data?.processing_status === "ready");
  const allDocs = useDocuments();
  const subjects = useSubjects(true);
  const folders = useFolders();
  const tasks = useTasks("all");
  const links = useDocumentTaskLinks();

  const [page, setPage] = useState(() => Math.max(1, Number(params.get("page")) || 1));
  const [panel, setPanel] = useState<Panel>(() => (["ask", "summary", "generate", "details"].includes(params.get("panel") ?? "") ? (params.get("panel") as Panel) : "ask"));
  const [url, setUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState(false);
  const [showText, setShowText] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const extra = useMemo(() => (params.get("with") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x) && x !== id), [params, id]);
  const scope = useMemo(() => [id, ...extra], [id, extra]);
  const titles = useMemo(() => Object.fromEntries((allDocs.data ?? []).map((d) => [d.id, d.title])), [allDocs.data]);

  const storagePath = doc.data?.storage_path ?? null;
  useEffect(() => {
    if (!storagePath) return;
    let cancelled = false;
    signedDocumentUrl(db, storagePath)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => !cancelled && setUrlError(true));
    return () => {
      cancelled = true;
    };
  }, [db, storagePath]);

  const processing = doc.data?.processing_status === "pending" || doc.data?.processing_status === "processing";
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => void doc.refetch(), 3000);
    return () => clearInterval(t);
  }, [processing, doc]);

  if (doc.isPending) return <Skeleton className="mx-auto h-[70vh] max-w-7xl rounded-card" />;
  if (doc.isError || !doc.data) return <QueryError onRetry={() => doc.refetch()} description={st(errorKey(doc.error))} />;
  const d = doc.data;
  const chunkList = chunks.data ?? [];
  const pageText = chunkList.filter((c) => (c.page_number ?? 1) === page || (d.kind !== "pdf" && c.page_number === null));
  const pages = pageNumbersOf(chunkList.map((c) => ({ pageNumber: c.page_number })));
  const subject = d.subject_id ? (subjects.data ?? []).find((s) => s.id === d.subject_id) : null;
  const hasText = chunkList.length > 0;
  const docLinks = (links.data ?? []).filter((l) => l.storage_path === d.storage_path);

  const reprocess = async () => {
    setReprocessing(true);
    try {
      await api.post(`/api/v1/documents/${d.id}/process`);
      await invalidate(STUDY_ROOT);
    } catch {
      toast({ title: st("materials.status.failed"), variant: "error" });
    } finally {
      setReprocessing(false);
    }
  };

  const update = async (patch: Parameters<typeof updateDocument>[2]) => {
    try {
      await updateDocument(db, d.id, patch);
      await invalidate(STUDY_ROOT);
      toast({ title: st("materials.toasts.updated"), variant: "success" });
    } catch (e) {
      toast({ title: st(errorKey(e)), variant: "error" });
    }
  };

  const viewer = () => {
    if (urlError && (d.kind === "pdf" || d.kind === "image") && !showText) return <p className="p-6 text-small text-foreground-secondary">{st("viewer.fileError")}</p>;
    if (d.kind === "pdf" && !showText) {
      return url ? <PdfViewer url={url} page={page} onPageChange={setPage} /> : <Skeleton className="m-4 h-[60vh]" />;
    }
    if (d.kind === "image" && !showText) {
      return url ? (
        <div className="h-full overflow-auto bg-background-secondary p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL of a private file */}
          <img src={url} alt={d.title} className="mx-auto max-w-full rounded-md shadow-card" />
        </div>
      ) : (
        <Skeleton className="m-4 h-[60vh]" />
      );
    }
    // Text, office files and the accessible text view of PDFs/images.
    return (
      <div className="h-full overflow-auto p-6">
        {processing ? (
          <p className="text-small text-foreground-secondary">{st("materials.status.processing")}</p>
        ) : !hasText ? (
          d.processing_error === "vision_requires_configuration" ? (
            <AiRequiresConfiguration compact />
          ) : (
            <p className="text-small text-foreground-secondary">{st(`materials.processing.${d.processing_error ?? "no_text"}`)}</p>
          )
        ) : (
          <article className="prose-sm mx-auto max-w-2xl space-y-3 text-body leading-relaxed">
            {(d.kind === "pdf" || pages.length > 1 ? pageText : chunkList).map((c) => (
              <p key={c.id} className="whitespace-pre-wrap">
                {c.content}
              </p>
            ))}
          </article>
        )}
      </div>
    );
  };

  const typeOf = materialTypeOf(d.tags);

  return (
    <div className="mx-auto flex h-[calc(100dvh-7rem)] max-w-[1600px] flex-col">
      <header className="mb-3 flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/study-materials"><ArrowLeft /> {st("materials.title")}</Link>
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-h3 font-semibold">{d.title}</h1>
        <SubjectLabel subject={subject} className="text-small text-foreground-secondary" />
        {typeOf ? <Badge variant="secondary">{st(`materials.types.${typeOf}`)}</Badge> : null}
        <StatusBadge doc={d} />
        {(d.kind === "pdf" || d.kind === "image") && hasText ? (
          <Button size="sm" variant="outline" leadingIcon={<FileText />} onClick={() => setShowText((v) => !v)} aria-pressed={showText}>
            {showText ? st("viewer.showOriginal") : st("viewer.showText")}
          </Button>
        ) : null}
        {url ? (
          <Button asChild size="sm" variant="ghost">
            <a href={url} download={d.title} rel="noopener"><Download /> 
              {st("common.actions.download")}
            </a>
          </Button>
        ) : null}
      </header>

      {d.kind !== "pdf" && pages.length > 1 ? (
        <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label={st("viewer.pages")}>
          {pages.map((p) => (
            <Button key={p} size="sm" variant={p === page ? "secondary" : "ghost"} onClick={() => setPage(p)} aria-selected={p === page} role="tab">
              {p}
            </Button>
          ))}
        </div>
      ) : null}

      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1 rounded-card border border-border bg-card">
        <ResizablePanel defaultSize="62%" minSize="30%">
          {viewer()}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="38%" minSize="25%">
          <Tabs value={panel} onValueChange={(v) => setPanel(v as Panel)} className="flex h-full flex-col p-3">
            <TabsList>
              <TabsTrigger value="ask">{st("workspace.ask")}</TabsTrigger>
              <TabsTrigger value="summary">{st("workspace.summary")}</TabsTrigger>
              <TabsTrigger value="generate">{st("workspace.generate")}</TabsTrigger>
              <TabsTrigger value="details">{st("workspace.details")}</TabsTrigger>
            </TabsList>
            <TabsContent value="ask" className="mt-3 min-h-0 flex-1">
              {hasText ? (
                <AskPanel
                  documentIds={scope}
                  titles={titles}
                  onCite={(c) => {
                    if (c.documentId === d.id) {
                      if (c.pageNumber) setPage(c.pageNumber);
                    } else router.push(`/study-materials/${c.documentId}${c.pageNumber ? `?page=${c.pageNumber}` : ""}`);
                  }}
                />
              ) : (
                <p className="text-small text-foreground-secondary">{processing ? st("materials.status.processing") : st("materials.processing.no_text")}</p>
              )}
            </TabsContent>
            <TabsContent value="summary" className="mt-3 min-h-0 flex-1 overflow-auto">
              <SummaryPanel
                key={d.ai_summary_generated_at ?? "none"}
                documentId={d.id}
                stored={parseStoredSummary(d.ai_summary, d.ai_summary_generated_at)}
                hasText={hasText}
                onPage={(p) => {
                  setShowText(false);
                  setPage(p);
                }}
                onSaved={() => void invalidate(STUDY_ROOT)}
              />
            </TabsContent>
            <TabsContent value="generate" className="mt-3 min-h-0 flex-1 space-y-6 overflow-auto">
              {hasText ? (
                <>
                  <section className="space-y-3">
                    <h2 className="text-body font-semibold">{st("workspace.makeFlashcards")}</h2>
                    <FlashcardGenerator source={{ documentId: d.id }} defaultSubjectId={d.subject_id} defaultDeckTitle={d.title} onSaved={(deckId) => router.push(`/exam-prep?tab=flashcards&deckId=${deckId}`)} />
                  </section>
                  <section className="space-y-3">
                    <h2 className="text-body font-semibold">{st("workspace.makeTest")}</h2>
                    <TestConfig source={{ documentId: d.id, subjectId: d.subject_id, title: d.title }} onCreated={(quizId, mode) => router.push(`/exam-prep?tab=tests&quizId=${quizId}&explain=${mode}`)} />
                  </section>
                </>
              ) : (
                <p className="text-small text-foreground-secondary">{st("materials.processing.no_text")}</p>
              )}
            </TabsContent>
            <TabsContent value="details" className="mt-3 min-h-0 flex-1 overflow-auto">
              <DetailsForm
                key={d.version}
                doc={d}
                onSave={update}
                subjects={subjects.data ?? []}
                folders={folders.data ?? []}
              />
              <Card variant="muted" className="mt-4 space-y-2 p-3 text-small">
                <h3 className="font-semibold">{st("materials.linkedTask")}</h3>
                {docLinks.length === 0 ? <p className="text-foreground-muted">{st("common.states.none")}</p> : null}
                <ul className="space-y-1">
                  {docLinks.map((l) => {
                    const task = (tasks.data ?? []).find((x) => x.id === l.task_id);
                    return (
                      <li key={l.id} className="flex items-center gap-2">
                        <Link href={`/assignments/${l.task_id}`} className="min-w-0 flex-1 truncate hover:underline">
                          {task?.title ?? st("materials.linkedTaskDone")}
                        </Link>
                        <Button size="sm" variant="ghost" leadingIcon={<Unlink />} onClick={async () => { await unlinkDocumentFromTask(db, l.id); await invalidate(STUDY_ROOT); }}>
                          {st("materials.unlink")}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                <Select
                  value={NONE}
                  onValueChange={async (taskId) => {
                    if (taskId === NONE || !d.storage_path) return;
                    await linkDocumentToTask(db, { storage_path: d.storage_path, title: d.title, mime_type: d.mime_type, size_bytes: d.size_bytes }, taskId);
                    await invalidate(STUDY_ROOT);
                  }}
                >
                  <SelectTrigger aria-label={st("materials.linkTask")}>
                    <span className="flex items-center gap-2">
                      <Link2 className="size-4" /> {st("materials.linkTask")}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {(tasks.data ?? [])
                      .filter((tk) => !docLinks.some((l) => l.task_id === tk.id))
                      .map((tk) => (
                        <SelectItem key={tk.id} value={tk.id}>
                          {tk.title}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </Card>
              <dl className="mt-4 grid grid-cols-2 gap-2 text-caption text-foreground-secondary">
                <dt>{st("materials.uploaded")}</dt>
                <dd>{fmt.date(d.created_at, "short")}</dd>
                {d.size_bytes ? (
                  <>
                    <dt>{st("materials.size")}</dt>
                    <dd>{formatBytes(d.size_bytes, locale)}</dd>
                  </>
                ) : null}
                {d.page_count ? (
                  <>
                    <dt>{st("viewer.pages")}</dt>
                    <dd>{d.page_count}</dd>
                  </>
                ) : null}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" leadingIcon={<RefreshCw />} loading={reprocessing} onClick={reprocess}>
                  {st("materials.reprocess")}
                </Button>
                <Button size="sm" variant="ghost" className="text-destructive" leadingIcon={<Trash2 />} onClick={() => setDeleting(true)}>
                  {st("common.actions.delete")}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </ResizablePanel>
      </ResizablePanelGroup>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        destructive
        title={st("materials.deleteOneTitle")}
        description={st("materials.deleteSelectedBody")}
        confirmLabel={st("common.actions.delete")}
        cancelLabel={st("common.actions.cancel")}
        onConfirm={async () => {
          await softDeleteDocument(db, d.id);
          await invalidate(STUDY_ROOT);
          router.push("/study-materials");
        }}
      />
    </div>
  );
}

function DetailsForm({
  doc,
  onSave,
  subjects,
  folders,
}: {
  doc: NonNullable<ReturnType<typeof useDocument>["data"]>;
  onSave: (patch: Parameters<typeof updateDocument>[2]) => Promise<void>;
  subjects: Parameters<typeof SubjectSelect>[0]["subjects"];
  folders: readonly { id: string; name: string }[];
}) {
  const st = useST();
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description ?? "");
  const [subjectId, setSubjectId] = useState(doc.subject_id);
  const [folderId, setFolderId] = useState(doc.folder_id);
  const [type, setType] = useState<MaterialType | null>(materialTypeOf(doc.tags));
  const [tags, setTags] = useState(userTags(doc.tags).join(", "));
  const [saving, setSaving] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setSaving(true);
        await onSave({ title: title.trim().slice(0, 300), description: description.trim() || null, subject_id: subjectId, folder_id: folderId, tags: withMaterialType(parseTags(tags), type) });
        setSaving(false);
      }}
    >
      <Field label={st("materials.titleField")}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </Field>
      <Field label={st("materials.description")}>
        <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label={st("common2.subject")}>{(p) => <SubjectSelect id={p.id} subjects={subjects} value={subjectId} onChange={setSubjectId} />}</Field>
      <Field label={st("materials.folder")}>
        {(p) => (
          <Select value={folderId ?? NONE} onValueChange={(v) => setFolderId(v === NONE ? null : v)}>
            <SelectTrigger id={p.id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{st("materials.unfiled")}</SelectItem>
              {folders.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label={st("materials.type")}>
        {(p) => (
          <Select value={type ?? NONE} onValueChange={(v) => setType(v === NONE ? null : (v as MaterialType))}>
            <SelectTrigger id={p.id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{st("common.states.notSet")}</SelectItem>
              {MATERIAL_TYPES.map((m) => (
                <SelectItem key={m} value={m}>
                  {st(`materials.types.${m}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label={st("materials.tags")} hint={st("materials.tagsHint")}>
        <Input value={tags} onChange={(e) => setTags(e.target.value)} />
      </Field>
      <Button type="submit" size="sm" loading={saving}>
        {st("common.actions.saveChanges")}
      </Button>
    </form>
  );
}
