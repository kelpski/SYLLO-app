"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { useT } from "@/lib/i18n/client";
import { Button, EmptyState } from "@syllo/ui";
import { buttonClasses } from "@/lib/ui-helpers";
import { reportClientError } from "@/lib/monitoring/report-client";

/** Shared `error.tsx` boundary for app routes. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    // Only the digest goes to the console; messages may contain user content. Sentry (when
    // configured) gets the error through the scrubber in lib/monitoring/scrub.ts.
    console.error("route error", error.digest ?? "no-digest");
    reportClientError(error);
  }, [error]);
  return (
    <EmptyState
      icon={<TriangleAlert />}
      title={t("errors.boundaryTitle")}
      description={
        <>
          {t("errors.boundaryBody")}
          {error.digest ? <span className="mt-2 block text-xs text-foreground-muted">{t("errors.reference", { id: error.digest })}</span> : null}
        </>
      }
      actions={
        <div className="flex gap-2">
          <Button onClick={reset}>
            <RotateCcw aria-hidden className="h-4 w-4" />
            {t("common.retry")}
          </Button>
          <Link href="/overview" className={buttonClasses("outline")}>
            {t("errors.goHome")}
          </Link>
        </div>
      }
    />
  );
}
