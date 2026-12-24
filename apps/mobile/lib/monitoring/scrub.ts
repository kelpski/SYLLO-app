/**
 * Privacy scrubber for Sentry events (mobile). MIRROR of `apps/web/lib/monitoring/scrub.ts` —
 * keep the two in sync (moving it into a package is pending; see docs/security/review-2026-12.md).
 * Mobile additions: touch breadcrumbs keep no labels, and RN/Expo contexts are allowed.
 *
 * Zerrlo's users are mostly minors, so monitoring data is treated as hostile by default:
 * - no request bodies, cookies, headers (except a request id), query strings or URL fragments;
 * - no user identity: user ids (and every UUID in text) become stable pseudonyms (`u_<hash>`);
 * - the same key/pattern redaction as the server logs (`@syllo/api/logging`): tokens, emails,
 *   passwords and anything under keys such as title, instructions, prompt, content, text, notes;
 * - Postgres error details that echo row values (`Key (…)=(…)`, `Failing row contains (…)`);
 * - console and input breadcrumbs are dropped (they can contain anything the user typed).
 *
 * Pure functions with no Sentry import, so they are unit-tested directly (scrub.test.ts).
 */
import { redact, redactString } from "@syllo/api/logging";

type Json = Record<string, unknown>;

const MAX_TEXT = 1_000;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const URL_WITH_QUERY = /\b(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/gi;
const PATH_WITH_QUERY = /(^|[\s(="'])(\/[\w\-./%~]*)[?#][^\s"'<>)]*/g;
const PG_KEY_DETAIL = /\bKey \(([^)]*)\)=\((?:[^()]|\([^()]*\))*\)/g;
const PG_FAILING_ROW = /\bFailing row contains \((?:[^()]|\([^()]*\))*\)/g;
const PG_VALUE_IN_QUOTES = /\b(invalid input syntax for type [\w ]+|invalid input value for enum [\w.]+): "[^"]*"/g;
const USER_ID_KEYS = /^(user_?id|userid|uid|sub|actor_?id|owner_?id)$/i;

/** Request headers worth keeping: none carries identity. */
const KEEP_HEADERS = new Set(["x-request-id", "content-type", "content-length"]);
/** `contexts` that Sentry fills with environment facts (no user data). Everything else is dropped. */
const KEEP_CONTEXTS = new Set(["os", "browser", "runtime", "device", "app", "culture", "trace", "cloud_resource", "react", "react_native_context", "expo"]);

// ── SHA-256 (sync, so beforeSend/beforeBreadcrumb stay synchronous on every runtime) ──
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(input: string): string {
  const msg = new TextEncoder().encode(input);
  const bitLen = msg.length * 8;
  const padded = new Uint8Array(((msg.length + 9 + 63) >> 6) << 6);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

/** Stable pseudonym for a user id or other identifier: correlates events without identifying anyone. */
export function pseudonymize(value: string): string {
  return `u_${sha256Hex(`syllo-sentry:${value.toLowerCase()}`).slice(0, 16)}`;
}

/** Free text: the logger's redaction, then UUIDs, URL query strings and Postgres value echoes. */
export function scrubText(value: string): string {
  const out = redactString(value.length > MAX_TEXT * 4 ? value.slice(0, MAX_TEXT * 4) : value)
    .replace(URL_WITH_QUERY, "$1?[redacted]")
    .replace(PATH_WITH_QUERY, "$1$2?[redacted]")
    .replace(PG_KEY_DETAIL, "Key ($1)=([redacted])")
    .replace(PG_FAILING_ROW, "Failing row contains ([redacted])")
    .replace(PG_VALUE_IN_QUOTES, '$1: "[redacted]"')
    .replace(UUID, (id) => pseudonymize(id));
  return out.length > MAX_TEXT ? `${out.slice(0, MAX_TEXT)}…` : out;
}

/** URL or path without query string or fragment; UUID path segments pseudonymised. */
export function scrubUrl(value: string): string {
  const cut = value.search(/[?#]/);
  const base = cut === -1 ? value : value.slice(0, cut);
  return redactString(base).replace(UUID, (id) => pseudonymize(id));
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrubValue(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Json = {};
    for (const [k, v] of Object.entries(value as Json)) {
      out[k] = USER_ID_KEYS.test(k) && typeof v === "string" ? pseudonymize(v) : scrubValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Key-based redaction (same key list as the server logs) followed by text scrubbing. */
export function scrubData(value: unknown): unknown {
  // `redact` keeps id keys (userId…) readable for logs; scrubValue then pseudonymises them.
  return scrubValue(redact(value));
}

function scrubRequest(request: Json | undefined): Json | undefined {
  if (!request) return undefined;
  const out: Json = {};
  if (typeof request.method === "string") out.method = request.method;
  if (typeof request.url === "string") out.url = scrubUrl(request.url);
  const headers = request.headers as Record<string, unknown> | undefined;
  if (headers && typeof headers === "object") {
    const kept: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) if (KEEP_HEADERS.has(k.toLowerCase()) && typeof v === "string") kept[k.toLowerCase()] = scrubText(v);
    if (Object.keys(kept).length) out.headers = kept;
  }
  // data (body), cookies, query_string, env and everything else are dropped.
  return out;
}

function scrubStack(stacktrace: Json | undefined): void {
  const frames = stacktrace?.frames;
  if (!Array.isArray(frames)) return;
  for (const f of frames as Json[]) {
    delete f.vars; // local variables can hold anything (request bodies, prompts, tokens)
    if (typeof f.abs_path === "string") f.abs_path = scrubUrl(f.abs_path);
    if (typeof f.filename === "string") f.filename = scrubUrl(f.filename);
  }
}

export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
  type?: string;
  level?: string;
  timestamp?: number;
}

/** `beforeBreadcrumb`: drops console/input breadcrumbs, strips URLs and data. */
export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(breadcrumb: T): T | null {
  const category = breadcrumb.category ?? "";
  if (category === "console" || category === "ui.input" || category.startsWith("ui.keypress")) return null;
  // RN touch breadcrumbs carry component labels/text (task titles): keep only that a touch happened.
  if (category === "touch") return { ...breadcrumb, message: undefined, data: undefined };
  const out = { ...breadcrumb };
  if (typeof out.message === "string") {
    // DOM paths carry attribute values (aria-label, title, alt, name) that can be task titles.
    out.message = scrubText(category.startsWith("ui.") ? out.message.replace(/\[([\w-]+)=("[^"]*"|'[^']*')\]/g, "[$1]") : out.message);
  }
  const data = out.data;
  if (data) {
    if (category === "fetch" || category === "xhr" || out.type === "http") {
      const kept: Record<string, unknown> = {};
      if (typeof data.method === "string") kept.method = data.method;
      if (typeof data.status_code === "number") kept.status_code = data.status_code;
      if (typeof data.url === "string") kept.url = scrubUrl(data.url);
      out.data = kept;
    } else if (category === "navigation") {
      out.data = {
        ...(typeof data.from === "string" ? { from: scrubUrl(data.from) } : {}),
        ...(typeof data.to === "string" ? { to: scrubUrl(data.to) } : {}),
      };
    } else {
      out.data = scrubData(data) as Record<string, unknown>;
    }
  }
  return out;
}

/**
 * `beforeSend` / `beforeSendTransaction`: returns a scrubbed copy of the event. Never throws; if
 * scrubbing fails the event is dropped rather than sent unscrubbed.
 */
export function scrubEvent<T extends object>(event: T): T | null {
  try {
    const e = structuredCloneSafe(event) as Json;

    const user = e.user as Json | undefined;
    if (user) {
      const id = typeof user.id === "string" || typeof user.id === "number" ? String(user.id) : null;
      e.user = id ? { id: pseudonymize(id) } : undefined;
      if (!id) delete e.user;
    }

    const request = scrubRequest(e.request as Json | undefined);
    if (request) e.request = request;
    else delete e.request;

    if (typeof e.message === "string") e.message = scrubText(e.message);
    const logentry = e.logentry as Json | undefined;
    if (logentry) {
      if (typeof logentry.message === "string") logentry.message = scrubText(logentry.message);
      delete logentry.params;
    }

    const exception = e.exception as { values?: Json[] } | undefined;
    for (const ex of exception?.values ?? []) {
      if (typeof ex.value === "string") ex.value = scrubText(ex.value);
      scrubStack(ex.stacktrace as Json | undefined);
    }
    for (const thread of ((e.threads as { values?: Json[] } | undefined)?.values ?? [])) scrubStack(thread.stacktrace as Json | undefined);

    if (Array.isArray(e.breadcrumbs)) {
      e.breadcrumbs = (e.breadcrumbs as ScrubbableBreadcrumb[]).map((b) => scrubBreadcrumb(b)).filter((b): b is ScrubbableBreadcrumb => b !== null);
    }

    if (e.extra) e.extra = scrubData(e.extra);
    if (e.tags && typeof e.tags === "object") {
      const tags: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(scrubData(e.tags) as Json)) if (v !== "[redacted]") tags[k] = v;
      e.tags = tags;
    }
    if (e.contexts && typeof e.contexts === "object") {
      const contexts: Json = {};
      for (const [k, v] of Object.entries(e.contexts as Json)) if (KEEP_CONTEXTS.has(k)) contexts[k] = scrubValue(v);
      e.contexts = contexts;
    }

    if (typeof e.transaction === "string") e.transaction = scrubUrl(e.transaction);
    if (Array.isArray(e.spans)) {
      for (const span of e.spans as Json[]) {
        if (typeof span.description === "string") span.description = scrubText(span.description);
        if (span.data && typeof span.data === "object") {
          const data: Json = {};
          for (const [k, v] of Object.entries(span.data as Json)) {
            if (/query|body|cookie|header|statement|params/i.test(k)) continue;
            data[k] = typeof v === "string" ? (/url|path|target|route/i.test(k) ? scrubUrl(v) : scrubText(v)) : v;
          }
          span.data = data;
        }
      }
    }

    delete e.modules;
    delete e.server_name; // host names of serverless instances are noise, not needed for triage
    return e as T;
  } catch {
    return null;
  }
}

function structuredCloneSafe(value: unknown): unknown {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch {
      // fall through (functions or other non-cloneable values)
    }
  }
  return JSON.parse(JSON.stringify(value));
}
