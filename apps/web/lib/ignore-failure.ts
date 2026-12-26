/**
 * Awaits best-effort work whose failure is harmless because the caller already has a fallback
 * (cleanup, cancelling a stream, leaving fullscreen). It never throws; in development the failure
 * is still printed so a real bug can't hide behind it.
 */
export async function ignoreFailure(work: Promise<unknown>, reason: string): Promise<void> {
  try {
    await work;
  } catch (error) {
    if (process.env.NODE_ENV === "development") console.warn(`Ignored failure: ${reason}`, error);
  }
}
