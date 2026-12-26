/**
 * Awaits best-effort work whose failure is harmless because the caller already has a fallback
 * (cache writes, haptics, clearing a notification). Resolves to `undefined` instead of throwing;
 * in development the failure is still printed so a real bug can't hide behind it.
 */
export async function ignoreFailure<T>(work: Promise<T>, reason: string): Promise<T | undefined> {
  try {
    return await work;
  } catch (error) {
    if (typeof __DEV__ !== "undefined" && __DEV__) console.warn(`Ignored failure: ${reason}`, error);
    return undefined;
  }
}
