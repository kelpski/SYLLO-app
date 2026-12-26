"use client";

import { useMutation } from "@tanstack/react-query";
import { Check, MessageSquarePlus, Pencil, Search, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button, ConfirmDialog, IconButton, Input, ScrollArea, Skeleton, cn, useToast } from "@syllo/ui";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useQuery } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { convKey, type Conversation } from "./types";

/** Searchable conversation history with inline rename and delete. */
export function ConversationSidebar({
  serverConfigured,
  activeId,
  onOpen,
  onNewChat,
  onDeleted,
  refreshConversations,
}: {
  serverConfigured: boolean;
  activeId: string | null;
  onOpen: (id: string) => void;
  onNewChat: () => void;
  onDeleted: (id: string) => void;
  refreshConversations: () => Promise<void>;
}) {
  const t = useT();
  const f = useFormat();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<Conversation | null>(null);

  const conversations = useQuery({
    queryKey: convKey(search),
    queryFn: () => api.get<{ conversations: Conversation[] }>(`/api/v1/ai/conversations${search ? `?search=${encodeURIComponent(search)}` : ""}`),
    enabled: serverConfigured,
  });

  const rename = useMutation({
    mutationFn: (v: { id: string; title: string }) => api.patch(`/api/v1/ai/conversations/${v.id}`, { title: v.title }),
    onSuccess: () => {
      setRenaming(null);
      void refreshConversations();
    },
  });

  return (
    <aside className="hidden w-64 shrink-0 flex-col gap-3 lg:flex" aria-label={t("assistantWeb.conversations")}>
      <Button variant="outline" leadingIcon={<MessageSquarePlus />} onClick={onNewChat}>
        {t("ai.composer.newChat")}
      </Button>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("assistantWeb.searchChats")} aria-label={t("assistantWeb.searchChats")} className="pl-9" />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {conversations.isPending && serverConfigured ? (
          <div className="space-y-2">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : (conversations.data?.conversations ?? []).length === 0 ? (
          <p className="px-2 py-4 text-small text-foreground-muted">{search ? t("assistantWeb.noMatches") : t("assistantWeb.noChats")}</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.data!.conversations.map((c) => (
              <li key={c.id} className="group">
                {renaming?.id === c.id ? (
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (renaming.title.trim()) rename.mutate({ id: c.id, title: renaming.title.trim() });
                    }}
                  >
                    <Input autoFocus value={renaming.title} maxLength={120} onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} aria-label={t("assistantWeb.rename")} className="h-8" />
                    <IconButton size="sm" type="submit" label={t("common.actions.save")}>
                      <Check />
                    </IconButton>
                    <IconButton size="sm" type="button" label={t("common.actions.cancel")} onClick={() => setRenaming(null)}>
                      <X />
                    </IconButton>
                  </form>
                ) : (
                  <div className={cn("flex items-center rounded-[10px] hover:bg-hover", activeId === c.id && "bg-primary-soft")}>
                    <button type="button" onClick={() => onOpen(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                      <span className="block truncate text-small font-medium">{c.title || t("assistantWeb.untitled")}</span>
                      {c.last_message_at ? <span className="block text-caption text-foreground-muted">{f.date(c.last_message_at, "short")}</span> : null}
                    </button>
                    <IconButton size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" label={t("assistantWeb.rename")} onClick={() => setRenaming({ id: c.id, title: c.title ?? "" })}>
                      <Pencil />
                    </IconButton>
                    <IconButton size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" label={t("common.actions.delete")} onClick={() => setDeleting(c)}>
                      <Trash2 />
                    </IconButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </ScrollArea>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("assistantWeb.deleteTitle")}
        description={t("assistantWeb.deleteBody", { title: deleting?.title || t("assistantWeb.untitled") })}
        confirmLabel={t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api.delete(`/api/v1/ai/conversations/${deleting.id}`);
            onDeleted(deleting.id);
            void refreshConversations();
          } catch (e) {
            toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
          }
          setDeleting(null);
        }}
      />
    </aside>
  );
}
