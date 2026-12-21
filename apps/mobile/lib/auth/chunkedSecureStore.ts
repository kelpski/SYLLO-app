/**
 * Supabase auth storage adapter backed by the iOS Keychain / Android Keystore via
 * expo-secure-store.
 *
 * SecureStore values should stay under ~2 KB (larger values log warnings and can fail on some
 * Android devices), while a Supabase session (access + refresh token + user JSON) is often
 * 3–5 KB. We split values into ≤1800-char chunks stored under `${key}.${i}` and record the
 * chunk count under `${key}.n`. Writes are ordered so a crash never leaves a half-written
 * session that parses: the count is written last and stale chunks are removed afterwards.
 */
export interface SecureKV {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export const CHUNK_SIZE = 1800;

/** SecureStore keys may only contain alphanumerics, ".", "-" and "_". */
export function sanitizeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function createChunkedStorage(store: SecureKV, chunkSize = CHUNK_SIZE) {
  const countKey = (k: string) => `${k}.n`;
  const chunkKey = (k: string, i: number) => `${k}.${i}`;

  async function readCount(k: string): Promise<number> {
    const raw = await store.getItemAsync(countKey(k));
    const n = raw == null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  return {
    async getItem(rawKey: string): Promise<string | null> {
      const k = sanitizeKey(rawKey);
      const n = await readCount(k);
      if (n === 0) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const part = await store.getItemAsync(chunkKey(k, i));
        if (part == null) return null; // corrupted / partially deleted → treat as signed out
        parts.push(part);
      }
      return parts.join("");
    },

    async setItem(rawKey: string, value: string): Promise<void> {
      const k = sanitizeKey(rawKey);
      const previous = await readCount(k);
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += chunkSize) chunks.push(value.slice(i, i + chunkSize));
      if (chunks.length === 0) chunks.push("");
      for (let i = 0; i < chunks.length; i++) await store.setItemAsync(chunkKey(k, i), chunks[i]!);
      await store.setItemAsync(countKey(k), String(chunks.length));
      for (let i = chunks.length; i < previous; i++) await store.deleteItemAsync(chunkKey(k, i));
    },

    async removeItem(rawKey: string): Promise<void> {
      const k = sanitizeKey(rawKey);
      const n = await readCount(k);
      await store.deleteItemAsync(countKey(k));
      for (let i = 0; i < n; i++) await store.deleteItemAsync(chunkKey(k, i));
    },
  };
}
