import Link from "next/link";
import type { ReactNode } from "react";
import { AuthShowcase } from "@/components/auth/auth-showcase";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/ui/logo";
import { getLegalUrl } from "@/lib/env";
import { getT } from "@/lib/i18n/server";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const { t, locale } = await getT();
  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-h-dvh flex-col px-6 py-8 sm:px-10 lg:px-16 xl:px-24">
        <header className="flex items-center justify-between">
          <Link href="/sign-in" aria-label="Syllo">
            <Logo />
          </Link>
          <LanguageSwitcher />
        </header>
        <main id="main" className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-[400px]">{children}</div>
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-foreground-muted">
          <span>© {new Date().getFullYear()} Syllo</span>
          <nav className="flex gap-4">
            <a className="hover:text-foreground" href={getLegalUrl("terms", locale)}>
              {t("common.legal.terms")}
            </a>
            <a className="hover:text-foreground" href={getLegalUrl("privacy", locale)}>
              {t("common.legal.privacy")}
            </a>
          </nav>
        </footer>
      </div>
      <aside className="sticky top-0 hidden h-dvh p-3 lg:block">
        <AuthShowcase t={t} />
      </aside>
    </div>
  );
}
