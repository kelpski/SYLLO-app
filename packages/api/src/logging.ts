/**
 * Structured logging with redaction. Logs must never contain tokens, passwords, email
 * addresses, cookies or user content (assignment text, chat messages, imports).
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  child(fields: Record<string, unknown>): Logger;
}

export type LogSink = (level: LogLevel, record: Record<string, unknown>) => void;

const REDACTED = "[redacted]";

/** Keys (case-insensitive, substring match) whose values are always removed. */
const SENSITIVE_KEY_PATTERNS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "apikey",
  "api_key",
  "email",
  "phone",
  "content",
  "body",
  "text",
  "message_text",
  "prompt",
  "instructions",
  "notes",
  "description",
  "title",
  "name",
  "birth",
  "address",
  "ip",
  "signature",
  "code_verifier",
  "nonce",
];

/** Keys that are safe even though they match a pattern above. */
const SAFE_KEYS = new Set(["requestid", "request_id", "route", "method", "status", "durationms", "code", "errorname", "level", "msg", "time", "userid", "user_id"]);

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_SECRET_PATTERN = /\b(sk|pk|rk|whsec)_(live|test)_[A-Za-z0-9]{8,}\b/g;

export function redactString(value: string): string {
  return value
    .replace(JWT_PATTERN, REDACTED)
    .replace(BEARER_PATTERN, `Bearer ${REDACTED}`)
    .replace(LONG_SECRET_PATTERN, REDACTED)
    .replace(EMAIL_PATTERN, "[email]");
}

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  if (SAFE_KEYS.has(k)) return false;
  return SENSITIVE_KEY_PATTERNS.some((p) => k.includes(p));
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") return redactString(value.length > 2000 ? `${value.slice(0, 2000)}…` : value);
  if (typeof value !== "object" || value === null) return value;
  if (value instanceof Error) {
    return { errorName: value.name, message: redactString(value.message) };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : redact(v, depth + 1);
  }
  return out;
}

const consoleSink: LogSink = (level, record) => {
  const line = JSON.stringify(record);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};

export function createLogger(options: { sink?: LogSink; base?: Record<string, unknown>; minLevel?: LogLevel } = {}): Logger {
  const sink = options.sink ?? consoleSink;
  const base = options.base ?? {};
  const order: LogLevel[] = ["debug", "info", "warn", "error"];
  const min = order.indexOf(options.minLevel ?? "info");

  const write = (level: LogLevel, message: string, fields?: Record<string, unknown>) => {
    if (order.indexOf(level) < min) return;
    const record = {
      level,
      time: new Date().toISOString(),
      msg: redactString(message),
      ...(redact({ ...base, ...fields }) as Record<string, unknown>),
    };
    sink(level, record);
  };

  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
    child: (fields) => createLogger({ sink, base: { ...base, ...fields }, minLevel: options.minLevel ?? "info" }),
  };
}
