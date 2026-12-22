"use client";

import { updateUserPreferences, unwrap } from "@syllo/database";
import { useQuery } from "@/lib/data/queries";
import { Database, Laptop, Link2 } from "lucide-react";
import { useState } from "react";
import { Badge, Card, Skeleton, Switch, useToast } from "@syllo/ui";
import { createApiClient } from "@syllo/api/client";
import type { SessionInfo } from "@syllo/api";
import { useAppSession } from "@/components/app-session";
import { errorKey } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useT } from "@/lib/i18n/client";

const COUNTED_TABLES = [
  "subjects",
  "tasks",
  "task_subtasks",
  "calendar_events",
  "recurring_events",
  "school_lessons",
  "study_sessions",
  "grades",
  "documents",
  "flashcards",
  "ai_conversations",
  "import_batches",
] as const;

const api = createApiClient({ baseUrl: typeof window === "undefined" ? "http://localhost" : window.location.origin });

export function PrivacyCenter() {
  const t = useT();
  const f = useFormat();
  const db = useSupabase();
  const { toast } = useToast();
  const { preferences } = useAppSession();
  const [ai, setAi] = useState(preferences?.ai_enabled ?? true);
  const [aiGrades, setAiGrades] = useState(preferences?.allow_ai_grades_context ?? false);
  const [retain, setRetain] = useState(preferences?.retain_import_uploads ?? false);
  const [hideWidgets, setHideWidgets] = useState(preferences?.hide_sensitive_widgets ?? false);

  const counts = useQuery({
    queryKey: ["privacy-counts"],
    queryFn: async () => {
      const results = await Promise.all(
        COUNTED_TABLES.map(async (table) => {
          const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
          return [table, error ? null : (count ?? 0)] as const;
        }),
      );
      return Object.fromEntries(results) as Record<(typeof COUNTED_TABLES)[number], number | null>;
    },
  });
  const connections = useQuery({
    queryKey: ["connections"],
    queryFn: async () => {
      const [cal, school] = await Promise.all([
        db.from("calendar_connections").select("id, provider, display_name, status, last_synced_at"),
        db.from("school_connections").select("id, provider, display_name, status, last_synced_at"),
      ]);
      return [...unwrap(cal, "connections.calendar"), ...unwrap(school, "connections.school")];
    },
  });
  const session = useQuery({ queryKey: ["me"], queryFn: () => api.get<SessionInfo>("/api/v1/me") });

  const toggle = async (patch: Parameters<typeof updateUserPreferences>[1], consent?: { type: "ai_processing" | "ai_grades_context"; granted: boolean }) => {
    try {
      await updateUserPreferences(db, patch);
      if (consent) await db.from("consent_records").insert({ consent_type: consent.type, granted: consent.granted, policy_version: "2026-12", source: "settings" });
      toast({ title: t("common.states.saved"), variant: "success" });
    } catch (e) {
      toast({ title: t(errorKey(e)), variant: "error" });
    }
  };

  return (
    <div className="space-y-6">
      <Card padding="md" className="space-y-4">
        <h3 className="flex items-center gap-2 text-h4">
          <Link2 aria-hidden className="size-4" /> {t("privacyWeb.connected")}
        </h3>
        {connections.isPending ? (
          <Skeleton className="h-10" />
        ) : (connections.data ?? []).length === 0 ? (
          <p className="text-small text-foreground-muted">{t("privacyWeb.noConnections")}</p>
        ) : (
          <ul className="space-y-2">
            {connections.data!.map((c) => (
              <li key={c.id} className="flex items-center justify-between text-small">
                <span>{c.display_name ?? c.provider}</span>
                <Badge>{c.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card padding="md" className="space-y-4">
        <h3 className="flex items-center gap-2 text-h4">
          <Database aria-hidden className="size-4" /> {t("privacyWeb.stored")}
        </h3>
        {counts.isPending ? (
          <Skeleton className="h-24" />
        ) : (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {COUNTED_TABLES.map((table) => (
              <div key={table} className="rounded-[12px] bg-background-secondary px-3 py-2">
                <dt className="text-caption text-foreground-muted">{t(`privacyWeb.tables.${table}`)}</dt>
                <dd className="text-h4 tabular-nums">{counts.data?.[table] ?? "—"}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="text-caption text-foreground-muted">{t("privacy.neverSell")}</p>
      </Card>

      <Card padding="md" className="space-y-4">
        <h3 className="text-h4">{t("privacyWeb.aiTitle")}</h3>
        {[
          { label: t("privacyWeb.aiEnabled"), hint: t("privacyWeb.aiEnabledHint"), value: ai, set: (v: boolean) => { setAi(v); void toggle({ ai_enabled: v }, { type: "ai_processing", granted: v }); } },
          { label: t("privacyWeb.aiGrades"), hint: t("privacyWeb.aiGradesHint"), value: aiGrades, set: (v: boolean) => { setAiGrades(v); void toggle({ allow_ai_grades_context: v }, { type: "ai_grades_context", granted: v }); } },
          { label: t("privacyWeb.retainUploads"), hint: t("privacyWeb.retainUploadsHint"), value: retain, set: (v: boolean) => { setRetain(v); void toggle({ retain_import_uploads: v }); } },
          { label: t("privacyWeb.hideWidgets"), hint: t("privacyWeb.hideWidgetsHint"), value: hideWidgets, set: (v: boolean) => { setHideWidgets(v); void toggle({ hide_sensitive_widgets: v }); } },
        ].map((row) => (
          <label key={row.label} className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-body font-medium">{row.label}</span>
              <span className="block text-caption text-foreground-muted">{row.hint}</span>
            </span>
            <Switch checked={row.value} onCheckedChange={row.set} />
          </label>
        ))}
      </Card>

      <Card padding="md" className="space-y-3">
        <h3 className="flex items-center gap-2 text-h4">
          <Laptop aria-hidden className="size-4" /> {t("privacyWeb.session")}
        </h3>
        {session.isPending ? (
          <Skeleton className="h-10" />
        ) : session.data ? (
          <dl className="grid gap-2 text-small sm:grid-cols-2">
            <div>
              <dt className="text-caption text-foreground-muted">{t("privacyWeb.signedInAt")}</dt>
              <dd>{session.data.session.authenticatedAt ? `${f.date(session.data.session.authenticatedAt, "short")} ${f.time(session.data.session.authenticatedAt)}` : "—"}</dd>
            </div>
            <div>
              <dt className="text-caption text-foreground-muted">{t("settings.signInMethods")}</dt>
              <dd>{session.data.user.providers.join(", ") || "email"}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-small text-foreground-muted">{t("settings.errorGeneric")}</p>
        )}
      </Card>
    </div>
  );
}
