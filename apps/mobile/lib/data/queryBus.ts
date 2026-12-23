/**
 * Tiny invalidation bus for cached queries. Keys are strings like `tasks`, `events:2026-12-21`.
 * `invalidate("events")` refreshes every key equal to or starting with `events:`.
 */
type Listener = (key: string) => void;

const listeners = new Set<Listener>();

export function onInvalidate(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function invalidate(...prefixes: string[]): void {
  for (const p of prefixes) for (const l of listeners) l(p);
}

export function matchesPrefix(key: string, prefix: string): boolean {
  return key === prefix || key.startsWith(`${prefix}:`) || prefix === "*";
}

type CacheListener = (key: string) => void;
const cacheListeners = new Set<CacheListener>();

/** The sync engine rewrote a cached snapshot: queries with this key re-read it from SQLite. */
export function notifyCacheWrite(key: string): void {
  for (const l of cacheListeners) l(key);
}

export function onCacheWrite(l: CacheListener): () => void {
  cacheListeners.add(l);
  return () => cacheListeners.delete(l);
}
