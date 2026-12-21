import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AppShell, SIDEBAR_COOKIE } from "@/components/shell/app-shell";
import { getShellUser } from "@/lib/auth/session";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [user, cookieStore] = await Promise.all([getShellUser(), cookies()]);
  return (
    <AppShell
      user={user}
      theme={parseTheme(cookieStore.get(THEME_COOKIE)?.value)}
      initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
    >
      {children}
    </AppShell>
  );
}
