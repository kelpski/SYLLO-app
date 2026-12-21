/**
 * Token encryption at rest (AES-256-GCM via WebCrypto `crypto.subtle`, available in Node 22 and
 * edge runtimes) and the TokenVault abstraction. Keys come from INTEGRATION_TOKEN_ENCRYPTION_KEY
 * (base64, 32 bytes). Ciphertext format: "v1.<keyId>.<iv b64url>.<ciphertext+tag b64url>".
 */
import type { webcrypto } from "node:crypto";
import type { OAuthTokens } from "./types";

type CryptoKey = webcrypto.CryptoKey;

const subtle = () => globalThis.crypto.subtle;

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64Decode(s: string): Uint8Array<ArrayBuffer> {
  const norm = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface EncryptionKey {
  id: string;
  key: CryptoKey;
}

/** Imports a base64/base64url 32-byte key. */
export async function importEncryptionKey(base64Key: string, id = "k1"): Promise<EncryptionKey> {
  const raw = b64Decode(base64Key.trim());
  if (raw.length !== 32) throw new Error("Token encryption key must be 32 bytes (base64-encoded)");
  const key = await subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  return { id, key };
}

/** Generates a new random key (base64url) — for setup scripts / tests. */
export function generateEncryptionKeyBase64(): string {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return b64urlEncode(raw);
}

/** `aad` binds the ciphertext to its context (e.g. "user:<id>:provider:google"). */
export async function encryptString(plaintext: string, key: EncryptionKey, aad: string): Promise<string> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const ct = await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
    key.key,
    new TextEncoder().encode(plaintext),
  );
  return `v1.${key.id}.${b64urlEncode(iv)}.${b64urlEncode(new Uint8Array(ct))}`;
}

/** Supports key rotation: pass all active keys; the key id in the payload selects one. */
export async function decryptString(payload: string, keys: readonly EncryptionKey[], aad: string): Promise<string> {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unsupported ciphertext format");
  const key = keys.find((k) => k.id === parts[1]);
  if (!key) throw new Error(`Unknown encryption key id ${parts[1]}`);
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: b64Decode(parts[2]!), additionalData: new TextEncoder().encode(aad) },
    key.key,
    b64Decode(parts[3]!),
  );
  return new TextDecoder().decode(pt);
}

// ── Token vault ───────────────────────────────────────────────────────────

export interface TokenRef {
  userId: string;
  provider: string;
  /** Account/connection id when a user connects several accounts of one provider. */
  accountId: string;
}

/** Persistence of ciphertext only (e.g. `integration_connections.encrypted_tokens`). */
export interface EncryptedTokenStore {
  get(ref: TokenRef): Promise<string | null>;
  put(ref: TokenRef, ciphertext: string): Promise<void>;
  delete(ref: TokenRef): Promise<void>;
}

export interface TokenVault {
  save(ref: TokenRef, tokens: OAuthTokens): Promise<void>;
  load(ref: TokenRef): Promise<OAuthTokens | null>;
  remove(ref: TokenRef): Promise<void>;
}

const aadFor = (ref: TokenRef) => `syllo-token:${ref.userId}:${ref.provider}:${ref.accountId}`;

/** Encrypts tokens before they reach storage; ciphertext is bound to user+provider+account. */
export class EncryptedTokenVault implements TokenVault {
  constructor(
    private readonly store: EncryptedTokenStore,
    /** First key encrypts; all keys can decrypt (rotation). */
    private readonly keys: readonly EncryptionKey[],
  ) {
    if (keys.length === 0) throw new Error("EncryptedTokenVault needs at least one key");
  }

  async save(ref: TokenRef, tokens: OAuthTokens): Promise<void> {
    await this.store.put(ref, await encryptString(JSON.stringify(tokens), this.keys[0]!, aadFor(ref)));
  }

  async load(ref: TokenRef): Promise<OAuthTokens | null> {
    const ct = await this.store.get(ref);
    if (!ct) return null;
    const tokens = JSON.parse(await decryptString(ct, this.keys, aadFor(ref))) as OAuthTokens;
    // Lazy re-encryption with the newest key after rotation.
    if (!ct.startsWith(`v1.${this.keys[0]!.id}.`)) await this.save(ref, tokens);
    return tokens;
  }

  async remove(ref: TokenRef): Promise<void> {
    await this.store.delete(ref);
  }
}

/** Builds keys from env: INTEGRATION_TOKEN_ENCRYPTION_KEY (+ optional _PREVIOUS for rotation). */
export async function loadEncryptionKeys(env: Readonly<Record<string, string | undefined>>): Promise<EncryptionKey[] | null> {
  const current = env.INTEGRATION_TOKEN_ENCRYPTION_KEY?.trim();
  if (!current) return null;
  const keys = [await importEncryptionKey(current, env.INTEGRATION_TOKEN_ENCRYPTION_KEY_ID?.trim() || "k1")];
  const prev = env.INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS?.trim();
  if (prev) keys.push(await importEncryptionKey(prev, env.INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS_ID?.trim() || "k0"));
  return keys;
}
