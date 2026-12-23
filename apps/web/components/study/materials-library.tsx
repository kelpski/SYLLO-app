"use client";

import { softDeleteDocument, updateDocument, type DocumentRow, type FolderRow, type TablesUpdate } from "@syllo/database";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  Spinner,
  cn,
  useToast,
} from "@syllo/ui";
import { FileImage, FileText, Folder, FolderPlus, FolderInput, Library, MessageSquareText, MoreHorizontal, Pencil, Presentation, Search, Tag, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { errorKey, useInvalidate, useSubjects, useTasks } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { MATERIAL_TYPES, materialTypeOf, parseTags, userTags, type MaterialType } from "@/lib/study/files";
import { STUDY_ROOT, useDocuments, useFolders, useStudyApi } from "@/lib/study/queries";
import { createFolder, deleteFolder, renameFolder } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { LoadingCards, QueryError, SubjectLabel, SubjectSelect } from "./common";
import { UploadDialog } from "./upload-dialog";

type FolderFilter = "all" | "unfiled" | string;

interface SearchResult {
  documents: { id: string; title: string }[];
  hits: { chunkId: string; documentId: string; title: string; pageNumber: number | null; content: string }[];
}

export function kindIcon(doc: Pick<DocumentRow, "kind" | "mime_type">) {
  if (doc.kind === "image") return FileImage;
  if (doc.mime_type?.includes("presentation")) return Presentation;
  return FileText;
}

export function StatusBadge({ doc }: { doc: Pick<DocumentRow, "processing_status" | "processing_error"> }) {
  const st = useST();
  if (doc.processing_status === "pending" || doc.processing_status === "processing") {
    return (
      <Badge variant="neutral">
        <Spinner size={10} /> {st("materials.status.processing")}
      </Badge>
    );
  }
  if (doc.processing_status === "failed") return <Badge variant="urgent">{st("materials.status.failed")}</Badge>;
  if (doc.processing_error === "vision_requires_configuration") return <Badge variant="warning">{st("materials.status.needsAi")}</Badge>;
  if (doc.processing_error === "no_text") return <Badge variant="outline">{st("materials.status.noText")}</Badge>;
  return null;
}

export function MaterialsLibrary() {
  const st = useST();
  const db = useSupabase();
  const api = useStudyApi();
  const router = useRouter();
  const fmt = useFormat();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const docs = useDocuments();
  const folders = useFolders();
  const subjects = useSubjects(true);
  const tasks = useTasks("all");

  const [folder, setFolder] = useState<FolderFilter>("all");
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [type, setType] = useState<MaterialType | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploadOpen, setUploadOpen] = useState(false);
  const [folderDialog, setFolderDialog] = useState<{ folder: FolderRow | null } | null>(null);
  const [folderName, setFolderName] = useState("");
  const [deleting, setDeleting] = useState<"selected" | FolderRow | null>(null);
  const [bulk, setBulk] = useState<null | "subject" | "folder" | "tag">(null);
  const [bulkSubject, setBulkSubject] = useState<string | null>(null);
  const [bulkTag, setBulkTag] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!debounced) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the result of a finished external search
      setSearch(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    api
      .get<SearchResult>(`/api/v1/documents/search?q=${encodeURIComponent(debounced)}`)
      .then((r) => !cancelled && setSearch(r))
      .catch(() => !cancelled && setSearch({ documents: [], hits: [] }))
      .finally(() => !cancelled && setSearching(false));
    return () => {
      cancelled = true;
    };
  }, [debounced, api]);

  // Poll while documents are being processed.
  const anyProcessing = (docs.data ?? []).some((d) => d.processing_status === "pending" || d.processing_status === "processing");
  useEffect(() => {
    if (!anyProcessing) return;
    const id = setInterval(() => void docs.refetch(), 4000);
    return () => clearInterval(id);
  }, [anyProcessing, docs]);

  const subjectById = useMemo(() => new Map((subjects.data ?? []).map((s) => [s.id, s])), [subjects.data]);
  const allTags = useMemo(() => [...new Set((docs.data ?? []).flatMap((d) => userTags(d.tags)))].sort((a, b) => a.localeCompare(b)), [docs.data]);

  const filtered = useMemo(() => {
    let list = docs.data ?? [];
    if (folder === "unfiled") list = list.filter((d) => !d.folder_id);
    else if (folder !== "all") list = list.filter((d) => d.folder_id === folder);
    if (subjectId) list = list.filter((d) => d.subject_id === subjectId);
    if (type) list = list.filter((d) => materialTypeOf(d.tags) === type);
    if (tag) list = list.filter((d) => d.tags.includes(tag));
    if (search) {
      const ids = new Set([...search.documents.map((d) => d.id), ...search.hits.map((h) => h.documentId)]);
      list = list.filter((d) => ids.has(d.id) || d.title.toLowerCase().includes(debounced.toLowerCase()));
    }
    return list;
  }, [docs.data, folder, subjectId, type, tag, search, debounced]);

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      await invalidate(STUDY_ROOT);
      toast({ title: st(success), variant: "success" });
    } catch (e) {
      toast({ title: st(errorKey(e)), variant: "error" });
    }
  };

  const selectedDocs = (docs.data ?? []).filter((d) => selected.has(d.id));

  const applyBulk = async (patch: (d: DocumentRow) => TablesUpdate<"documents">) => {
    await run(() => Promise.all(selectedDocs.map((d) => updateDocument(db, d.id, patch(d)))), "materials.toasts.updated");
    setBulk(null);
    setSelected(new Set());
  };

  const folderList = folders.data ?? [];

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={st("materials.title")}
        description={st("materials.subtitle")}
        actions={
          <Button leadingIcon={<Upload />} onClick={() => setUploadOpen(true)}>
            {st("materials.upload")}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-6" aria-label={st("materials.filters")}>
          <nav className="space-y-1">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-caption font-semibold uppercase tracking-wide text-foreground-muted">{st("materials.folders")}</h2>
              <IconButton
                size="sm"
                label={st("materials.newFolder")}
                onClick={() => {
                  setFolderName("");
                  setFolderDialog({ folder: null });
                }}
              >
                <FolderPlus />
              </IconButton>
            </div>
            {[
              { id: "all", name: st("materials.allMaterials"), icon: Library },
              { id: "unfiled", name: st("materials.unfiled"), icon: FileText },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFolder(f.id)}
                className={cn("flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-small hover:bg-hover", folder === f.id && "bg-primary-soft font-medium text-primary-text")}
                aria-current={folder === f.id ? "true" : undefined}
              >
                <f.icon aria-hidden className="size-4" /> {f.name}
              </button>
            ))}
            {folderList.map((f) => (
              <div key={f.id} className={cn("group flex items-center rounded-control hover:bg-hover", folder === f.id && "bg-primary-soft")}>
                <button
                  type="button"
                  onClick={() => setFolder(f.id)}
                  className={cn("flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-small", folder === f.id && "font-medium text-primary-text")}
                  aria-current={folder === f.id ? "true" : undefined}
                >
                  <Folder aria-hidden className="size-4 shrink-0" /> <span className="truncate">{f.name}</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton size="sm" label={st("common.a11y.moreOptions")} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                      <MoreHorizontal />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        setFolderName(f.name);
                        setFolderDialog({ folder: f });
                      }}
                    >
                      <Pencil /> {st("common.actions.rename")}
                    </DropdownMenuItem>
                    <DropdownMenuItem destructive onSelect={() => setDeleting(f)}>
                      <Trash2 /> {st("common.actions.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </nav>

          <div className="space-y-2">
            <h2 className="text-caption font-semibold uppercase tracking-wide text-foreground-muted">{st("common2.subject")}</h2>
            <SubjectSelect subjects={subjects.data ?? []} value={subjectId} onChange={setSubjectId} noneLabel={st("materials.allSubjects")} />
          </div>

          <div className="space-y-2">
            <h2 className="text-caption font-semibold uppercase tracking-wide text-foreground-muted">{st("materials.type")}</h2>
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_TYPES.map((m) => (
                <button key={m} type="button" onClick={() => setType(type === m ? null : m)} aria-pressed={type === m}>
                  <Badge variant={type === m ? "primary" : "outline"} size="md">
                    {st(`materials.types.${m}`)}
                  </Badge>
                </button>
              ))}
            </div>
          </div>

          {allTags.length ? (
            <div className="space-y-2">
              <h2 className="text-caption font-semibold uppercase tracking-wide text-foreground-muted">{st("materials.tags")}</h2>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tg) => (
                  <button key={tg} type="button" onClick={() => setTag(tag === tg ? null : tg)} aria-pressed={tag === tg}>
                    <Badge variant={tag === tg ? "primary" : "neutral"} size="md">
                      #{tg}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </aside>

        <section className="min-w-0 space-y-4">
          <Input
            leadingIcon={<Search />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={st("materials.searchPlaceholder")}
            aria-label={st("common.actions.search")}
            trailing={searching ? <Spinner size={14} /> : query ? <IconButton size="sm" label={st("common.actions.clear")} onClick={() => setQuery("")}><X /></IconButton> : null}
          />

          {search && search.hits.length ? (
            <Card className="p-4">
              <h2 className="mb-2 text-small font-semibold">{st("materials.contentMatches", { count: search.hits.length })}</h2>
              <ul className="divide-y divide-border">
                {search.hits.slice(0, 8).map((h) => (
                  <li key={h.chunkId}>
                    <Link href={`/study-materials/${h.documentId}${h.pageNumber ? `?page=${h.pageNumber}` : ""}`} className="block py-2 hover:bg-hover">
                      <span className="text-small font-medium">{h.title}</span>
                      {h.pageNumber ? <span className="ml-2 text-caption text-foreground-muted">{st("viewer.pageShort", { page: h.pageNumber })}</span> : null}
                      <p className="line-clamp-2 text-caption text-foreground-secondary">{h.content}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {selected.size ? (
            <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-card border border-border bg-elevated p-2 shadow-elevated" role="toolbar" aria-label={st("materials.bulk.toolbar")}>
              <span className="px-2 text-small font-medium">{st("materials.bulk.selected", { count: selected.size })}</span>
              <Button size="sm" variant="ai" leadingIcon={<MessageSquareText />} onClick={() => {
                const [first, ...rest] = [...selected];
                router.push(`/study-materials/${first}?with=${rest.join(",")}&panel=ask`);
              }}>
                {st("materials.bulk.ask")}
              </Button>
              <Button size="sm" variant="outline" leadingIcon={<FolderInput />} onClick={() => setBulk("folder")}>
                {st("materials.bulk.move")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setBulkSubject(null); setBulk("subject"); }}>
                {st("materials.bulk.subject")}
              </Button>
              <Button size="sm" variant="outline" leadingIcon={<Tag />} onClick={() => { setBulkTag(""); setBulk("tag"); }}>
                {st("materials.bulk.tag")}
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive" leadingIcon={<Trash2 />} onClick={() => setDeleting("selected")}>
                {st("common.actions.delete")}
              </Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
                {st("common.actions.clear")}
              </Button>
            </div>
          ) : null}

          {docs.isPending ? (
            <LoadingCards count={6} />
          ) : docs.isError ? (
            <QueryError onRetry={() => docs.refetch()} />
          ) : (docs.data ?? []).length === 0 ? (
            <Card>
              <EmptyState
                icon={<Library />}
                title={st("materials.emptyTitle")}
                description={st("materials.emptyBody")}
                actions={
                  <Button leadingIcon={<Upload />} onClick={() => setUploadOpen(true)}>
                    {st("materials.upload")}
                  </Button>
                }
              />
            </Card>
          ) : filtered.length === 0 ? (
            <Card>
              <EmptyState size="sm" icon={<Search />} title={st("materials.noMatches")} description={st("materials.noMatchesBody")} />
            </Card>
          ) : (
            <>
              <div className="flex items-center gap-2 text-small text-foreground-secondary">
                <Checkbox
                  aria-label={st("common.actions.selectAll")}
                  checked={filtered.every((d) => selected.has(d.id)) ? true : filtered.some((d) => selected.has(d.id)) ? "indeterminate" : false}
                  onCheckedChange={(v) => setSelected(v ? new Set(filtered.map((d) => d.id)) : new Set())}
                />
                {st("materials.count", { count: filtered.length })}
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.map((d) => {
                  const Icon = kindIcon(d);
                  const mt = materialTypeOf(d.tags);
                  const checked = selected.has(d.id);
                  return (
                    <li key={d.id}>
                      <Card variant="interactive" className={cn("relative flex h-full flex-col gap-3 p-4", checked && "border-primary ring-1 ring-primary")}>
                        <div className="flex items-start gap-3">
                          <Checkbox checked={checked} onCheckedChange={() => toggle(d.id)} aria-label={st("materials.selectDoc", { title: d.title })} className="relative z-10 mt-1" />
                          <span className="grid size-9 shrink-0 place-items-center rounded-control bg-background-secondary">
                            <Icon aria-hidden className="size-5 text-foreground-secondary" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <Link href={`/study-materials/${d.id}`} className="line-clamp-2 text-body font-medium after:absolute after:inset-0 hover:underline">
                              {d.title}
                            </Link>
                            <p className="mt-0.5 text-caption text-foreground-muted">
                              {fmt.date(d.created_at, "short")}
                              {d.page_count ? ` · ${st("viewer.pagesCount", { count: d.page_count })}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="mt-auto flex flex-wrap items-center gap-1.5 text-caption">
                          <SubjectLabel subject={d.subject_id ? subjectById.get(d.subject_id) : null} className="mr-1 text-foreground-secondary" />
                          {mt ? <Badge variant="secondary">{st(`materials.types.${mt}`)}</Badge> : null}
                          {userTags(d.tags).slice(0, 3).map((tg) => (
                            <Badge key={tg} variant="neutral">
                              #{tg}
                            </Badge>
                          ))}
                          <StatusBadge doc={d} />
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      </div>

      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        subjects={subjects.data ?? []}
        folders={folderList}
        tasks={tasks.data ?? []}
        defaultFolderId={folder !== "all" && folder !== "unfiled" ? folder : null}
        defaultSubjectId={subjectId}
      />

      <Dialog open={folderDialog !== null} onOpenChange={(o) => !o && setFolderDialog(null)}>
        <DialogContent size="sm" closeLabel={st("common.actions.close")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = folderName.trim();
              if (!name) return;
              const f = folderDialog?.folder;
              void run(() => (f ? renameFolder(db, f.id, name) : createFolder(db, { name, subject_id: subjectId })), f ? "materials.toasts.folderRenamed" : "materials.toasts.folderCreated");
              setFolderDialog(null);
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{folderDialog?.folder ? st("materials.renameFolder") : st("materials.newFolder")}</DialogTitle>
            </DialogHeader>
            <Field label={st("materials.folderName")}>
              <Input value={folderName} onChange={(e) => setFolderName(e.target.value)} maxLength={120} autoFocus />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setFolderDialog(null)}>
                {st("common.actions.cancel")}
              </Button>
              <Button type="submit" disabled={!folderName.trim()}>
                {st("common.actions.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={bulk !== null} onOpenChange={(o) => !o && setBulk(null)}>
        <DialogContent size="sm" closeLabel={st("common.actions.close")}>
          <DialogHeader>
            <DialogTitle>{bulk ? st(`materials.bulk.${bulk === "folder" ? "move" : bulk}`) : ""}</DialogTitle>
          </DialogHeader>
          {bulk === "folder" ? (
            <ul className="space-y-1">
              {[{ id: null as string | null, name: st("materials.unfiled") }, ...folderList.map((f) => ({ id: f.id as string | null, name: f.name }))].map((f) => (
                <li key={f.id ?? "none"}>
                  <Button variant="ghost" fullWidth className="justify-start" leadingIcon={<Folder />} onClick={() => void applyBulk(() => ({ folder_id: f.id }))}>
                    {f.name}
                  </Button>
                </li>
              ))}
            </ul>
          ) : bulk === "subject" ? (
            <div className="space-y-4">
              <SubjectSelect subjects={subjects.data ?? []} value={bulkSubject} onChange={setBulkSubject} />
              <DialogFooter>
                <Button onClick={() => void applyBulk(() => ({ subject_id: bulkSubject }))}>{st("common.actions.apply")}</Button>
              </DialogFooter>
            </div>
          ) : bulk === "tag" ? (
            <div className="space-y-4">
              <Field label={st("materials.tags")} hint={st("materials.tagsHint")}>
                <Input value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} autoFocus />
              </Field>
              <DialogFooter>
                <Button disabled={!parseTags(bulkTag).length} onClick={() => void applyBulk((d) => ({ tags: [...new Set([...d.tags, ...parseTags(bulkTag)])] }))}>
                  {st("common.actions.add")}
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={deleting === "selected" ? st("materials.deleteSelectedTitle", { count: selected.size }) : st("materials.deleteFolderTitle")}
        description={deleting === "selected" ? st("materials.deleteSelectedBody") : st("materials.deleteFolderBody")}
        confirmLabel={st("common.actions.delete")}
        cancelLabel={st("common.actions.cancel")}
        onConfirm={async () => {
          if (deleting === "selected") {
            await run(() => Promise.all(selectedDocs.map((d) => softDeleteDocument(db, d.id))), "materials.toasts.deleted");
            setSelected(new Set());
          } else if (deleting) {
            const f = deleting;
            await run(() => deleteFolder(db, f.id), "materials.toasts.folderDeleted");
            if (folder === f.id) setFolder("all");
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}
