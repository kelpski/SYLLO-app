/** Honest notice for server features that are unavailable / not configured / offline. */
import { CloudOff, Settings2, ServerCrash } from "lucide-react-native";

import { EmptyState, ErrorState } from "@/components/ui";
import { isApiError } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function apiErrorKind(e: unknown): "offline" | "requires_configuration" | "unavailable" | "subscription_required" | "rate_limited" | "other" {
  if (!isApiError(e)) return "other";
  if (e.code === "offline") return "offline";
  if (e.code === "requires_configuration") return "requires_configuration";
  if (e.code === "subscription_required") return "subscription_required";
  if (e.code === "rate_limited") return "rate_limited";
  if (e.code === "unavailable" || e.code === "timeout" || e.code === "not_found") return "unavailable";
  return "other";
}

export function ApiStateNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const kind = apiErrorKind(error);
  if (kind === "offline") return <EmptyState icon={CloudOff} tone="warning" title={t("sync.offline")} body={t("mobile.api.offline")} />;
  if (kind === "requires_configuration")
    return <EmptyState icon={Settings2} tone="warning" title={t("mobile.api.notConfiguredTitle")} body={t("mobile.api.notConfiguredBody")} />;
  if (kind === "unavailable")
    return <EmptyState icon={ServerCrash} tone="warning" title={t("mobile.api.unavailableTitle")} body={t("mobile.api.unavailableBody")} action={onRetry ? { label: t("common.actions.retry"), onPress: onRetry } : undefined} />;
  if (kind === "subscription_required") return <EmptyState icon={Settings2} title={t("mobile.api.proTitle")} body={t("mobile.api.proBody")} />;
  if (kind === "rate_limited") return <EmptyState icon={Settings2} tone="warning" title={t("mobile.api.rateLimitedTitle")} body={t("mobile.api.rateLimitedBody")} />;
  return <ErrorState message={error instanceof Error ? error.message : undefined} onRetry={onRetry} />;
}
