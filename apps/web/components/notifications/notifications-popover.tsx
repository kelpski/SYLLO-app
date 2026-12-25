"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, IconButton, Popover, PopoverContent, PopoverTrigger, Skeleton, cn } from "@syllo/ui";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useQuery } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string | null;
  scheduled_for: string;
  read_at: string | null;
  task_id: string | null;
  data: { deepLink?: string } | null;
}

const KEY = ["notifications"] as const;

/** Maps a mobile deep link (werloo://tasks/<id>) to the web route. */
function webHref(n: NotificationItem): string | null {
  if (n.task_id) return `/assignments?task=${n.task_id}`;
  const link = n.data?.deepLink ?? "";
  // werloo:// (current) and syllo:// (notifications created before the rebrand)
  const m = /^(?:werloo|zerrlo|syllo):\/\/([a-z-]+)(?:\/([\w-]+))?/i.exec(link);
  if (!m) return null;
  const map: Record<string, string> = { today: "/overview", tasks: "/assignments", calendar: "/calendar", import: "/import", focus: "/focus", insights: "/analytics" };
  return map[m[1]!] ?? null;
}

/** In-app inbox backed by `/api/v1/notifications` (server-scheduled reminders). */
export function NotificationsPopover() {
  const t = useT();
  const f = useFormat();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<{ notifications: NotificationItem[]; unread: number }>("/api/v1/notifications?limit=30"), refetchInterval: 5 * 60_000 });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/api/v1/notifications/${id}/read`), onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }) });
  const unread = q.data?.unread ?? 0;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label={unread ? t("notifWeb.unreadLabel", { count: unread }) : t("shell.notifications")} className="relative">
          <Bell />
          {unread ? <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-urgent" aria-hidden /> : null}
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-small font-semibold">{t("shell.notifications")}</p>
          {unread ? (
            <Button size="sm" variant="ghost" leadingIcon={<CheckCheck />} onClick={() => read.mutate("all")}>
              {t("notifications.markAllRead")}
            </Button>
          ) : null}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : q.isError ? (
          <p className="px-4 py-8 text-center text-small text-foreground-muted">{t(apiErrorInfo(q.error).messageKey)}</p>
        ) : q.data.notifications.length === 0 ? (
          <p className="px-4 py-8 text-center text-small text-foreground-muted">{t("shell.notificationsEmpty")}</p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto">
            {q.data.notifications.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={cn("flex w-full gap-3 px-4 py-3 text-left hover:bg-hover", !n.read_at && "bg-primary-soft/40")}
                  onClick={() => {
                    if (!n.read_at) read.mutate(n.id);
                    const href = webHref(n);
                    if (href) router.push(href);
                  }}
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-primary")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-small font-medium">{n.title}</span>
                    {n.body ? <span className="block text-caption text-foreground-secondary">{n.body}</span> : null}
                    <span className="block text-caption text-foreground-muted">
                      {t(`notifications.categories.${n.category}`)} · {f.date(n.scheduled_for, "short")} {f.time(n.scheduled_for)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
