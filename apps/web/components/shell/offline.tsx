"use client";

import { OfflineBanner } from "@syllo/ui";
import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

export function ConnectionBanner() {
  const t = useT();
  const online = useOnline();
  // Writes need a connection and the banner says so (no offline mutation queue on the web yet).
  return <OfflineBanner offline={!online} message={t("shellWeb.offline")} />;
}
