"use client";

import { archiveSubject, reorderSubjects, softDeleteSubject, type SubjectRow } from "@syllo/database";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, BookOpen, GripVertical, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  Skeleton,
  Switch,
  cn,
  useToast,
} from "@syllo/ui";
import { PageHeader } from "@/components/page-header";
import { errorKey, useInvalidate, useSubjects, useTasks } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { hexToColorKey, normalizeIconName } from "@/lib/subjects/appearance";
import { SubjectBadgeIcon } from "./appearance-pickers";
import { SubjectFormDialog } from "./subject-form-dialog";

export function SubjectsManager() {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const subjects = useSubjects(true);
  const tasks = useTasks("all");
  const [editing, setEditing] = useState<SubjectRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<SubjectRow | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const all = useMemo(() => subjects.data ?? [], [subjects.data]);
  const active = all.filter((s) => !s.archived_at);
  const archived = all.filter((s) => s.archived_at);
  const openCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const task of tasks.data ?? []) if (task.subject_id) m.set(task.subject_id, (m.get(task.subject_id) ?? 0) + 1);
    return m;
  }, [tasks.data]);

  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      await invalidate("subjects", "calendar", "tasks");
      toast({ title: t(success), variant: "success" });
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
    }
  };

  const move = (id: string, delta: number) => {
    const ids = active.map((s) => s.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void run(() => reorderSubjects(db, ids), "subjectsPage.toasts.reordered");
  };

  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = active.map((s) => s.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    ids.splice(to, 0, ...ids.splice(from, 1));
    setDragId(null);
    void run(() => reorderSubjects(db, ids), "subjectsPage.toasts.reordered");
  };

  const openForm = (s: SubjectRow | null) => {
    setEditing(s);
    setFormOpen(true);
  };

  const card = (s: SubjectRow, index: number, isArchived: boolean) => {
    const color = hexToColorKey(s.color, s.name);
    const count = openCount.get(s.id) ?? 0;
    return (
      <li
        key={s.id}
        draggable={!isArchived}
        onDragStart={() => setDragId(s.id)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => dropOn(s.id)}
        className={cn("group", dragId === s.id && "opacity-50")}
      >
        <Card variant="interactive" className="flex h-full flex-col gap-4 p-5">
          <div className="flex items-start gap-3">
            {!isArchived ? <GripVertical aria-hidden className="mt-2.5 size-4 shrink-0 cursor-grab text-foreground-disabled opacity-0 transition-opacity group-hover:opacity-100" /> : null}
            <SubjectBadgeIcon color={color} icon={normalizeIconName(s.icon)} />
            <div className="min-w-0 flex-1">
              {/* Active cards sit directly under the page h1; archived ones under the "Archived" h2. */}
              {isArchived ? <h3 className="truncate text-body font-semibold">{s.name}</h3> : <h2 className="truncate text-body font-semibold">{s.name}</h2>}
              <p className="truncate text-small text-foreground-muted">
                {[s.teacher_name, s.room ? t("dashboard.nextLesson.room", { room: s.room }) : null].filter(Boolean).join(" · ") || t("subjectsPage.noDetails")}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" label={t("common.a11y.moreOptions")}>
                  <MoreHorizontal />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => openForm(s)}>
                  <Pencil /> {t("common.actions.edit")}
                </DropdownMenuItem>
                {!isArchived ? (
                  <>
                    <DropdownMenuItem disabled={index === 0} onSelect={() => move(s.id, -1)}>
                      <ArrowUp /> {t("subjectsPage.moveUp")}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={index === active.length - 1} onSelect={() => move(s.id, 1)}>
                      <ArrowDown /> {t("subjectsPage.moveDown")}
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuItem onSelect={() => void run(() => archiveSubject(db, s.id, !isArchived), isArchived ? "subjectsPage.toasts.restored" : "subjectsPage.toasts.archived")}>
                  {isArchived ? <ArchiveRestore /> : <Archive />} {isArchived ? t("common.actions.restore") : t("common.actions.archive")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem destructive onSelect={() => setDeleting(s)}>
                  <Trash2 /> {t("common.actions.delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="mt-auto flex items-center justify-between">
            <Link href={`/assignments?subject=${s.id}`} className="text-small font-medium text-primary-text hover:underline">
              {count > 0 ? t("common.count.tasks", { count }) : t("subjectsPage.noOpenTasks")}
            </Link>
            {s.short_name ? <Badge variant="outline">{s.short_name}</Badge> : null}
          </div>
        </Card>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t("nav.subjects")}
        description={t("subjectsPage.subtitle")}
        actions={
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-small text-foreground-secondary">
              <Switch checked={showArchived} onCheckedChange={setShowArchived} />
              {t("subjectsPage.showArchived")}
            </label>
            <Button leadingIcon={<Plus />} onClick={() => openForm(null)}>
              {t("subjectsPage.add")}
            </Button>
          </div>
        }
      />

      {subjects.isPending ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, n) => (
            <li key={`skeleton-${n}`}>
              <Skeleton className="h-36 rounded-card" />
            </li>
          ))}
        </ul>
      ) : subjects.isError ? (
        <Card>
          <ErrorState title={t("errors.server.title")} description={t(errorKey(subjects.error))} onRetry={() => subjects.refetch()} retryLabel={t("common.actions.retry")} />
        </Card>
      ) : active.length === 0 && !showArchived ? (
        <Card>
          <EmptyState
            icon={<BookOpen />}
            title={t("subjectsPage.emptyTitle")}
            description={t("subjectsPage.emptyBody")}
            actions={
              <Button leadingIcon={<Plus />} onClick={() => openForm(null)}>
                {t("subjectsPage.add")}
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{active.map((s, i) => card(s, i, false))}</ul>
          {showArchived ? (
            <section className="mt-10">
              <h2 className="mb-3 text-h4">{t("subjectsPage.archived")}</h2>
              {archived.length === 0 ? (
                <p className="text-small text-foreground-muted">{t("subjectsPage.noArchived")}</p>
              ) : (
                <ul className="grid gap-4 opacity-80 sm:grid-cols-2 xl:grid-cols-3">{archived.map((s, i) => card(s, i, true))}</ul>
              )}
            </section>
          ) : null}
        </>
      )}

      <SubjectFormDialog open={formOpen} onOpenChange={setFormOpen} subject={editing} nextSortOrder={active.length} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("subjectsPage.confirmDeleteTitle")}
        description={deleting ? t("subjectsPage.confirmDeleteBody", { name: deleting.name }) : undefined}
        confirmLabel={t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={async () => {
          if (deleting) await run(() => softDeleteSubject(db, deleting.id), "subjectsPage.toasts.deleted");
          setDeleting(null);
        }}
      />
    </div>
  );
}
