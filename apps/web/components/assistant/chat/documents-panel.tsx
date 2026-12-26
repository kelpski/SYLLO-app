"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import { Button, EmptyState, Skeleton } from "@syllo/ui";
import { useQuery } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { MAX_ATTACHMENTS, type Attachment, type DocumentRow } from "./types";

/** Split-view list of the student's study materials that can be attached to the chat. */
export function DocumentsPanel({ attachments, setAttachments }: { attachments: Attachment[]; setAttachments: (fn: (list: Attachment[]) => Attachment[]) => void }) {
  const t = useT();
  const db = useSupabase();
  const documents = useQuery({
    queryKey: ["assistant-documents"],
    queryFn: async () => {
      const { data, error } = await db.from("documents").select("id, title, storage_path, mime_type, processing_status").is("deleted_at", null).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as DocumentRow[];
    },
  });

  const attachDocument = (d: DocumentRow) => {
    if (!d.storage_path) return;
    const storagePath = `documents/${d.storage_path}`;
    if (attachments.some((a) => a.storagePath === storagePath)) return;
    setAttachments((a) => [...a, { storagePath, mimeType: d.mime_type ?? "application/pdf", name: d.title }].slice(0, MAX_ATTACHMENTS));
  };

  return (
    <aside className="hidden w-80 shrink-0 flex-col rounded-2xl border border-border bg-card lg:flex" aria-label={t("assistantWeb.documents")} data-testid="assistant-docs">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-label">{t("assistantWeb.documents")}</p>
        <Link href="/study-materials" className="text-small font-medium text-primary-text hover:underline">
          {t("assistantWeb.openLibrary")}
        </Link>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {documents.isPending ? (
          <Skeleton className="h-20" />
        ) : (documents.data ?? []).length === 0 ? (
          <EmptyState size="sm" icon={<FileText />} title={t("assistantWeb.noDocs")} description={t("assistantWeb.noDocsHint")} />
        ) : (
          <ul className="space-y-1.5">
            {documents.data!.map((d) => {
              const attached = attachments.some((a) => a.storagePath === `documents/${d.storage_path}`);
              return (
                <li key={d.id} className="flex items-center gap-2 rounded-[10px] border border-border px-3 py-2">
                  <FileText aria-hidden className="size-4 shrink-0 text-foreground-muted" />
                  <Link href={`/study-materials/${d.id}`} className="min-w-0 flex-1 truncate text-small hover:underline">
                    {d.title}
                  </Link>
                  <Button size="sm" variant={attached ? "secondary" : "ghost"} disabled={attached || !d.storage_path || d.processing_status !== "ready"} onClick={() => attachDocument(d)}>
                    {attached ? t("taskAi.added") : t("assistantWeb.useInChat")}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-caption text-foreground-muted">{t("assistantWeb.docsHint")}</p>
      </div>
    </aside>
  );
}
