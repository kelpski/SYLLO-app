import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { I18nProvider } from "@/lib/i18n/client";
import { REDUCED_MOTION_COOKIE } from "@/lib/motion-pref";
import { getLocale, getMessageOverlay } from "@/lib/i18n/server";
import { parseTheme, THEME_BOOTSTRAP_SCRIPT, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Werloo", template: "%s · Werloo" },
  description: "Your school week, in one place. Your homework, deadlines, timetable and personal schedule, intelligently planned.",
  applicationName: "Werloo",
  robots: { index: false, follow: false }, // the app is private; the marketing site is indexed
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F8FC" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1020" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [cookieStore, headerStore, locale] = await Promise.all([cookies(), headers(), getLocale()]);
  const theme = parseTheme(cookieStore.get(THEME_COOKIE)?.value);
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const overlay = await getMessageOverlay(locale);
  const reducedMotion = cookieStore.get(REDUCED_MOTION_COOKIE)?.value === "1";
  return (
    <html
      lang={locale}
      data-theme={theme}
      data-reduced-motion={reducedMotion ? "true" : undefined}
      className={inter.variable}
      suppressHydrationWarning
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <I18nProvider locale={locale} overlay={overlay}>
          <Providers reducedMotion={reducedMotion}>{children}</Providers>
        </I18nProvider>
      </body>
    </html>
  );
}
