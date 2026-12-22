"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionProvider, ToastProvider, TooltipProvider } from "@syllo/ui";
import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { isRepositoryError } from "@syllo/database";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (count, error) => {
          // Don't retry permission / validation errors; retry transient ones twice.
          if (isRepositoryError(error) && !["network", "unknown"].includes(error.code)) return false;
          return count < 2;
        },
      },
      mutations: { networkMode: "online" },
    },
  });
}

export function Providers({ reducedMotion, children }: { reducedMotion: boolean; children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  const t = useT();
  return (
    <QueryClientProvider client={client}>
      <MotionProvider reducedMotion={reducedMotion ? "always" : "user"}>
        <TooltipProvider>
          <ToastProvider label={t("shell.notifications")} closeLabel={t("common.actions.close")}>
            {children}
          </ToastProvider>
        </TooltipProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
}
