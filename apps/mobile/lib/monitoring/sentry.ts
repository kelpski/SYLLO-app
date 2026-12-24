/**
 * Sentry for the mobile app — only initialised when EXPO_PUBLIC_SENTRY_DSN is set. Same privacy
 * defaults as web: no default PII, no replay/screenshots/view hierarchy, every event and
 * breadcrumb scrubbed (`scrub.ts`), user ids hashed.
 */
import * as Sentry from "@sentry/react-native";

import { env } from "../env";
import { pseudonymize, scrubBreadcrumb, scrubEvent } from "./scrub";

let started = false;

export function initMonitoring(): void {
  if (started || !env.sentryDsn) return;
  started = true;
  Sentry.init({
    dsn: env.sentryDsn,
    environment: env.appVariant,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableAutoSessionTracking: true,
    tracesSampleRate: 0,
    maxBreadcrumbs: 30,
    maxValueLength: 1000,
    beforeSend: (e) => scrubEvent(e),
    beforeSendTransaction: (e) => scrubEvent(e),
    beforeBreadcrumb: (b) => scrubBreadcrumb(b),
  });
}

/** Hashed id only (never email / name). */
export function setMonitoringUser(userId: string | null): void {
  if (!started) return;
  Sentry.setUser(userId ? { id: pseudonymize(userId) } : null);
}
