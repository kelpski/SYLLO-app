const INCOMING_ID = /^[A-Za-z0-9_-]{8,128}$/;

/** Reuses a well-formed incoming `x-request-id` (e.g. from Vercel) or generates a new one. */
export function getRequestId(headers: { get(name: string): string | null }): string {
  const incoming = headers.get("x-request-id") ?? headers.get("x-vercel-id");
  if (incoming && INCOMING_ID.test(incoming)) return incoming;
  return crypto.randomUUID();
}
