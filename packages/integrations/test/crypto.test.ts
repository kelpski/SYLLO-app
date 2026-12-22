import { describe, expect, it } from "vitest";
import { decryptString, EncryptedTokenVault, encryptString, generateEncryptionKeyBase64, importEncryptionKey, loadEncryptionKeys, type EncryptedTokenStore, type TokenRef } from "../src/crypto";
import type { OAuthTokens } from "../src/types";

class MemStore implements EncryptedTokenStore {
  data = new Map<string, string>();
  k = (r: TokenRef) => `${r.userId}/${r.provider}/${r.accountId}`;
  async get(r: TokenRef) {
    return this.data.get(this.k(r)) ?? null;
  }
  async put(r: TokenRef, c: string) {
    this.data.set(this.k(r), c);
  }
  async delete(r: TokenRef) {
    this.data.delete(this.k(r));
  }
}

const tokens: OAuthTokens = { accessToken: "ya29.secret", refreshToken: "1//refresh", expiresAt: null, scope: null, tokenType: "Bearer" };
const ref: TokenRef = { userId: "u1", provider: "google", accountId: "a1" };

describe("AES-GCM token encryption", () => {
  it("round-trips and binds ciphertext to its context (AAD)", async () => {
    const key = await importEncryptionKey(generateEncryptionKeyBase64());
    const ct = await encryptString("hello", key, "ctx-a");
    expect(ct).toMatch(/^v1\.k1\./);
    expect(await decryptString(ct, [key], "ctx-a")).toBe("hello");
    await expect(decryptString(ct, [key], "ctx-b")).rejects.toThrow();
    const tampered = ct.slice(0, -2) + (ct.endsWith("A") ? "BB" : "AA");
    await expect(decryptString(tampered, [key], "ctx-a")).rejects.toThrow();
  });

  it("uses a fresh IV each time", async () => {
    const key = await importEncryptionKey(generateEncryptionKeyBase64());
    expect(await encryptString("x", key, "a")).not.toBe(await encryptString("x", key, "a"));
  });

  it("rejects keys of the wrong size", async () => {
    await expect(importEncryptionKey(btoa("short"))).rejects.toThrow();
  });

  it("vault stores only ciphertext and supports rotation", async () => {
    const store = new MemStore();
    const old = await importEncryptionKey(generateEncryptionKeyBase64(), "k0");
    const v0 = new EncryptedTokenVault(store, [old]);
    await v0.save(ref, tokens);
    const raw = [...store.data.values()][0]!;
    expect(raw).not.toContain("ya29");
    const fresh = await importEncryptionKey(generateEncryptionKeyBase64(), "k1");
    const v1 = new EncryptedTokenVault(store, [fresh, old]);
    expect(await v1.load(ref)).toEqual(tokens);
    expect([...store.data.values()][0]!.startsWith("v1.k1.")).toBe(true); // re-encrypted with new key
    // Ciphertext cannot be moved to another user.
    store.data.set("u2/google/a1", [...store.data.values()][0]!);
    await expect(v1.load({ ...ref, userId: "u2" })).rejects.toThrow();
    await v1.remove(ref);
    expect(await v1.load(ref)).toBeNull();
  });

  it("loads keys from env", async () => {
    expect(await loadEncryptionKeys({})).toBeNull();
    const keys = await loadEncryptionKeys({ INTEGRATION_TOKEN_ENCRYPTION_KEY: generateEncryptionKeyBase64(), INTEGRATION_TOKEN_ENCRYPTION_KEY_PREVIOUS: generateEncryptionKeyBase64() });
    expect(keys?.map((k) => k.id)).toEqual(["k1", "k0"]);
  });
});
