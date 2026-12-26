"use client";

import { CalendarSync, CheckCircle2, FileUp, History, Link2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Skeleton, useToast } from "@syllo/ui";
import { INTEGRATION_ICONS, useAvailabilityLabel } from "@/components/forms/integrations-list";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useInvalidate, useQuery } from "@/lib/data/queries";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { IntegrationStatus } from "@/lib/integrations-status";
import { withContentKeys } from "@syllo/utils";

interface Connection {
  id: string;
  provider: string;
  display_name: string | null;
  status: string;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
}
interface ImportItem {
  id: string;
  kind: string;
  status: string;
  title: string | null;
  candidate_count: number | null;
  created_at: string;
}

const CATEGORIES = ["school", "calendar", "input"] as const;
const BADGE: Record<string, "success" | "warning" | "neutral" | "outline"> = { available: "success", requires_configuration: "warning", requires_partnership: "warning", planned: "neutral", unavailable: "outline" };

/** Integrations: honest catalogue, calendar file import, Google Calendar connection and import history. */
export function IntegrationsPage({ catalog }: { catalog: IntegrationStatus[] }) {
  const t = useT();
  const f = useFormat();
  const label = useAvailabilityLabel();
  const params = useSearchParams();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const icsRef = useRef<HTMLInputElement | null>(null);
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsResult, setIcsResult] = useState<{ calendarName: string; imported: number; warnings: Array<{ key: string; params?: Record<string, string | number> }> } | null>(null);

  const connections = useQuery({ queryKey: ["integrations"], queryFn: () => api.get<{ connections: Connection[] }>("/api/v1/integrations") });
  const imports = useQuery({ queryKey: ["imports", "history"], queryFn: () => api.get<{ imports: ImportItem[] }>("/api/v1/imports?limit=20") });

  const googleStatus = params.get("google");
  useEffect(() => {
    if (!googleStatus) return;
    toast({ title: t(`integrationsPage.google.${googleStatus}`), variant: googleStatus === "connected" ? "success" : "warning" });
    window.history.replaceState(null, "", "/integrations");
  }, [googleStatus, t, toast]);

  const importIcs = async (file: File | undefined) => {
    if (!file) return;
    setIcsBusy(true);
    setIcsResult(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await api.postForm<{ calendarName: string; imported: number; warnings: Array<{ key: string; params?: Record<string, string | number> }> }>("/api/v1/imports/ics", form);
      setIcsResult(res);
      await invalidate("calendar", "integrations", "planning");
    } catch (e) {
      const info = apiErrorInfo(e);
      const key = info.details?.messageKey as string | undefined;
      toast({ title: key && t(key) !== key ? t(key) : t(info.messageKey), variant: "error" });
    } finally {
      setIcsBusy(false);
      if (icsRef.current) icsRef.current.value = "";
    }
  };

  const action = (e: IntegrationStatus) => {
    if (e.availability !== "available") return null;
    switch (e.id) {
      case "ics_import":
        return (
          <Button size="sm" variant="secondary" leadingIcon={<FileUp />} loading={icsBusy} onClick={() => icsRef.current?.click()}>
            {t("integrationsPage.importIcs")}
          </Button>
        );
      case "google_calendar":
        return (
          <Button asChild size="sm" variant="secondary" leadingIcon={<Link2 />}>
            <a href="/api/v1/integrations/google/authorize?returnTo=/integrations">{connections.data?.connections.some((c) => c.provider === "google" && c.status === "active") ? t("integrationsPage.reconnect") : t("integrationsPage.connect")}</a>
          </Button>
        );
      case "screenshot_import":
      case "pdf_import":
      case "text_import":
        return (
          <Button asChild size="sm" variant="ghost">
            <Link href="/import">{t("integrationsPage.open")}</Link>
          </Button>
        );
      case "manual":
        return (
          <Button asChild size="sm" variant="ghost">
            <Link href="/assignments">{t("integrationsPage.open")}</Link>
          </Button>
        );
      default:
        return null;
    }
  };

  return (
    <div className="mx-auto max-w-[1100px] space-y-6" data-testid="integrations">
      <div>
        <h1 className="text-h2">{t("nav.integrations")}</h1>
        <p className="text-body text-foreground-secondary">{t("integrationsPage.subtitle")}</p>
      </div>
      <input ref={icsRef} type="file" hidden accept=".ics,text/calendar" onChange={(e) => void importIcs(e.target.files?.[0])} />
      {icsResult ? (
        <Card variant="muted" padding="md" className="flex items-start gap-3" role="status">
          <CheckCircle2 aria-hidden className="mt-0.5 size-5 text-success-text" />
          <div className="space-y-1 text-small">
            <p className="font-medium">{t("integrationsPage.icsDone", { count: icsResult.imported, name: icsResult.calendarName })}</p>
            {withContentKeys(icsResult.warnings, (w) => t(w.key, w.params)).map(({ key, item: w }) => (
              <p key={key} className="text-foreground-secondary">
                {t(w.key, w.params)}
              </p>
            ))}
            <Link href="/calendar" className="font-medium text-primary-text hover:underline">
              {t("integrationsPage.openCalendar")}
            </Link>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {CATEGORIES.map((cat) => (
            <section key={cat} aria-labelledby={`int-${cat}`} className="space-y-2">
              <h2 id={`int-${cat}`} className="text-label text-foreground-secondary">
                {t(`integrationsPage.categories.${cat}`)}
              </h2>
              <ul className="divide-y divide-border rounded-[16px] border border-border bg-card">
                {catalog
                  .filter((e) => e.category === cat)
                  .map((e) => {
                    const Icon = INTEGRATION_ICONS[e.id];
                    return (
                      <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-background-secondary">
                          <Icon aria-hidden className="size-[18px] text-foreground-secondary" />
                        </span>
                        <div className="min-w-48 flex-1">
                          <p className="flex items-center gap-2 text-body font-medium">
                            {t(e.nameKey)}
                            {e.direction === "two_way" ? <Badge variant="outline">{t("integrationsPage.twoWay")}</Badge> : null}
                          </p>
                          <p className="text-small text-foreground-secondary">{e.reason ? t(e.reason.key, e.reason.params as Record<string, string>) : t(e.descriptionKey)}</p>
                        </div>
                        <Badge variant={BADGE[e.availability] ?? "outline"}>{label(e.availability)}</Badge>
                        {action(e)}
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarSync aria-hidden className="size-4 text-foreground-muted" /> {t("integrationsPage.connections")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {connections.isPending ? (
                <Skeleton className="h-16" />
              ) : connections.isError ? (
                <p className="text-small text-foreground-muted">{t(apiErrorInfo(connections.error).messageKey)}</p>
              ) : connections.data.connections.length === 0 ? (
                <p className="text-small text-foreground-muted">{t("integrationsPage.noConnections")}</p>
              ) : (
                <ul className="space-y-2">
                  {connections.data.connections.map((c) => (
                    <li key={c.id} className="rounded-[10px] border border-border px-3 py-2">
                      <p className="flex items-center justify-between gap-2 text-small font-medium">
                        <span className="truncate">{c.display_name ?? c.provider}</span>
                        <Badge variant={c.status === "active" ? "success" : "warning"}>{t(`integrationsPage.connStatus.${c.status}`)}</Badge>
                      </p>
                      <p className="text-caption text-foreground-muted">
                        {t(`integrationsPage.providers.${c.provider}`)}
                        {c.last_synced_at ? ` · ${t("integrationsPage.lastSync", { when: `${f.date(c.last_synced_at, "short")} ${f.time(c.last_synced_at)}` })}` : ""}
                      </p>
                      {c.last_error ? <p className="text-caption text-urgent-text">{c.last_error}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History aria-hidden className="size-4 text-foreground-muted" /> {t("importWeb.history")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {imports.isPending ? (
                <Skeleton className="h-16" />
              ) : (imports.data?.imports ?? []).length === 0 ? (
                <p className="text-small text-foreground-muted">{t("importWeb.noHistory")}</p>
              ) : (
                <ul className="space-y-1.5">
                  {imports.data!.imports.map((h) => (
                    <li key={h.id} className="text-small">
                      <span className="font-medium">{h.title || t(`import.sources.${h.kind}`)}</span>
                      <span className="block text-caption text-foreground-muted">
                        {f.date(h.created_at, "short")} · {t(`importWeb.status.${h.status}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
