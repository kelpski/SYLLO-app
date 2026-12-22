"use client";

import { useToast } from "@syllo/ui";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { errorKey } from "@/lib/data/queries";
import { useT } from "@/lib/i18n/client";

/** Wraps a save action: pending state, error message, success toast and server re-render. */
export function useSave() {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>, options: { toast?: boolean; refresh?: boolean } = {}) => {
      setSaving(true);
      setError(null);
      try {
        await fn();
        if (options.toast !== false) toast({ title: t("common.states.saved"), variant: "success" });
        if (options.refresh !== false) router.refresh();
        return true;
      } catch (e) {
        setError(t(errorKey(e)));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [router, t, toast],
  );
  return { saving, error, run, setError };
}
