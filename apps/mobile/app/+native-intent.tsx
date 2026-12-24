/**
 * Expo Router hook for every system deep link (cold start and while running): unknown schemes,
 * external hosts and open-redirect tricks are rewritten to Home before routing.
 */
import { safeAppPath } from "@/lib/deepLinks";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return safeAppPath(path, "/");
}
