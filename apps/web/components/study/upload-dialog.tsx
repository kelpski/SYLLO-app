"use client";

import { createDocument, type FolderRow, type SubjectRow, type TaskRow } from "@syllo/database";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  useToast,
} from "@syllo/ui";
import { CheckCircle2, FileUp, TriangleAlert, X } from "lucide-react";
import { useRef, useState } from "react";
import { useAppSession } from "@/components/app-session";
import { useLocale } from "@/lib/i18n/client";
import { useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import {
  ACCEPT_ATTRIBUTE,
  MATERIAL_TYPES,
  documentStoragePath,
  formatBytes,
  parseTags,
  titleFromFileName,
  validateUpload,
  withMaterialType,
  type MaterialType,
} from "@/lib/study/files";
import { STUDY_ROOT, useStudyApi } from "@/lib/study/queries";
import { linkDocumentToTask, removeDocumentFile, uploadDocumentFile } from "@/lib/study/repo";
import { useST } from "@/lib/study/use-st";
import { NONE, SubjectSelect } from "./common";

interface Pending {
  key: string;
  file: File;
  error: "type" | "size" | "empty" | null;
  state: "ready" | "uploading" | "processing" | "done" | "failed";
}

export function UploadDialog({
  open,
  onOpenChange,
  subjects,
  folders,
  tasks,
  defaultFolderId,
  defaultSubjectId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  subjects: readonly SubjectRow[];
  folders: readonly FolderRow[];
  tasks: readonly TaskRow[];
  defaultFolderId: string | null;
  defaultSubjectId: string | null;
}) {
  const st = useST();
  const locale = useLocale();
  const db = useSupabase();
  const api = useStudyApi();
  const { userId } = useAppSession();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Pending[]>([]);
  const [subjectId, setSubjectId] = useState<string | null>(defaultSubjectId);
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId);
  const [type, setType] = useState<MaterialType | null>(null);
  const [tags, setTags] = useState("");
  const [taskId, setTaskId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const add = (files: FileList | File[]) => {
    const next = [...files].map((file) => {
      const v = validateUpload(file);
      return { key: `${file.name}-${file.size}-${crypto.randomUUID()}`, file, error: v.ok ? null : v.error, state: "ready" as const };
    });
    setItems((cur) => [...cur, ...next].slice(0, 20));
  };

  const setState = (key: string, state: Pending["state"]) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, state } : i)));

  const reset = () => {
    setItems([]);
    setTags("");
    setTaskId(null);
    setType(null);
  };

  const upload = async () => {
    setBusy(true);
    let ok = 0;
    for (const item of items) {
      if (item.error || item.state === "done") continue;
      const v = validateUpload(item.file);
      if (!v.ok) continue;
      setState(item.key, "uploading");
      const id = crypto.randomUUID();
      const path = documentStoragePath(userId, id, item.file.name);
      try {
        await uploadDocumentFile(db, path, item.file, v.type.mime);
        let doc;
        try {
          doc = await createDocument(db, {
            id,
            title: titleFromFileName(item.file.name),
            kind: v.type.kind,
            storage_bucket: "documents",
            storage_path: path,
            mime_type: v.type.mime,
            size_bytes: item.file.size,
            subject_id: subjectId,
            folder_id: folderId,
            tags: withMaterialType(parseTags(tags), type),
            processing_status: "pending",
          });
        } catch (e) {
          await removeDocumentFile(db, path); // never leave orphaned files
          throw e;
        }
        // The file itself is saved at this point, so these follow-ups warn instead of failing the upload.
        const name = item.file.name;
        if (taskId) {
          await linkDocumentToTask(db, { ...doc, storage_path: path }, taskId).catch(() => toast({ title: st("upload.errors.link", { name }), variant: "warning" }));
        }
        setState(item.key, "processing");
        await api.post(`/api/v1/documents/${doc.id}/process`).catch(() => toast({ title: st("upload.errors.process", { name }), variant: "warning" }));
        setState(item.key, "done");
        ok++;
      } catch {
        setState(item.key, "failed");
      }
    }
    setBusy(false);
    await invalidate(STUDY_ROOT);
    if (ok > 0) toast({ title: st("upload.done", { count: ok }), variant: "success" });
  };

  const valid = items.filter((i) => !i.error && i.state === "ready").length;
  const allDone = items.length > 0 && items.every((i) => i.error || i.state === "done" || i.state === "failed");

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent size="lg" closeLabel={st("common.actions.close")}>
        <DialogHeader>
          <DialogTitle>{st("upload.title")}</DialogTitle>
          <DialogDescription>{st("upload.description")}</DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-border-strong p-6 text-center transition-colors",
            dragging && "border-primary bg-primary-soft",
          )}
        >
          <FileUp aria-hidden className="size-7 text-foreground-muted" />
          <p className="text-small text-foreground-secondary">{st("upload.drop")}</p>
          <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
            {st("upload.choose")}
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) add(e.target.files);
              e.target.value = "";
            }}
          />
          <p className="text-caption text-foreground-muted">{st("upload.limits")}</p>
        </div>

        {items.length ? (
          <ul className="max-h-48 space-y-1.5 overflow-auto">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-2 rounded-control bg-background-secondary px-3 py-2 text-small">
                {i.error || i.state === "failed" ? <TriangleAlert aria-hidden className="size-4 text-urgent" /> : i.state === "done" ? <CheckCircle2 aria-hidden className="size-4 text-success" /> : null}
                <span className="min-w-0 flex-1 truncate">{i.file.name}</span>
                <span className="text-caption text-foreground-muted">{formatBytes(i.file.size, locale)}</span>
                {i.error ? (
                  <Badge variant="urgent">{st(`upload.errors.${i.error}`)}</Badge>
                ) : i.state !== "ready" ? (
                  <Badge variant={i.state === "failed" ? "urgent" : i.state === "done" ? "success" : "neutral"}>{st(`upload.state.${i.state}`)}</Badge>
                ) : null}
                {!busy && i.state !== "done" ? (
                  <IconButton size="sm" label={st("common.actions.remove")} onClick={() => setItems((cur) => cur.filter((x) => x.key !== i.key))}>
                    <X />
                  </IconButton>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={st("common2.subject")}>
            {(p) => <SubjectSelect id={p.id} subjects={subjects} value={subjectId} onChange={setSubjectId} />}
          </Field>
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
          <Field label={st("materials.linkedTask")} hint={st("materials.linkedTaskHint")}>
            {(p) => (
              <Select value={taskId ?? NONE} onValueChange={(v) => setTaskId(v === NONE ? null : v)}>
                <SelectTrigger id={p.id}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{st("common.states.none")}</SelectItem>
                  {tasks.map((task) => (
                    <SelectItem key={task.id} value={task.id}>
                      {task.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={st("materials.tags")} hint={st("materials.tagsHint")} className="sm:col-span-2">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={st("materials.tagsPlaceholder")} />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {allDone ? st("common.actions.done") : st("common.actions.cancel")}
          </Button>
          {!allDone ? (
            <Button onClick={upload} loading={busy} disabled={valid === 0} leadingIcon={<FileUp />}>
              {st("upload.submit", { count: valid })}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
