import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AppSessionProvider } from "@/components/app-session";
import { AppShell, SIDEBAR_COOKIE } from "@/components/shell/app-shell";
import { getAppSession } from "@/lib/auth/session";
import { getPlan } from "@/lib/data/entitlements";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [session, cookieStore] = await Promise.all([getAppSession(), cookies()]);
  const plan = await getPlan();
  return (
    <AppSessionProvider value={session}>
      <AppShell
        theme={parseTheme(cookieStore.get(THEME_COOKIE)?.value)}
        initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
        plan={plan}
      >
        {children}
      </AppShell>
    </AppSessionProvider>
  );
}
