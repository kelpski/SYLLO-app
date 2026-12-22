/**
 * Expo Push API sender (https://exp.host/--/api/v2/push/send). Server-side only.
 *
 * EXPO_ACCESS_TOKEN is optional: Expo accepts unauthenticated sends unless "Enhanced push
 * security" is enabled for the project. Set EXPO_PUSH_SECURITY_ENABLED=true to declare that it is
 * on; then a missing token makes the sender report `requires_configuration` instead of failing
 * every request.
 */
import type { MessageRef, PlannedNotification } from "./types";

export const EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send";
export const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const SEND_BATCH = 100;
const RECEIPT_BATCH = 1000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ExpoPushMessage {
  to: string;
  title?: string;
  body?: string;
  data?: Record<string, string>;
  sound?: "default" | null;
  ttl?: number;
  expiration?: number;
  priority?: "default" | "normal" | "high";
  channelId?: string;
  categoryId?: string;
  badge?: number;
  mutableContent?: boolean;
}

export type ExpoTicket = { status: "ok"; id: string } | { status: "error"; message: string; details?: { error?: string } };

export interface PushDevice {
  token: string;
  platform: "ios" | "android";
}

export interface PushConfig {
  accessToken: string | null;
  securityEnabled: boolean;
}

export function loadPushConfig(env: Readonly<Record<string, string | undefined>>): PushConfig {
  return {
    accessToken: env.EXPO_ACCESS_TOKEN?.trim() || null,
    securityEnabled: env.EXPO_PUSH_SECURITY_ENABLED?.trim() === "true",
  };
}

export function pushAvailability(config: PushConfig): { availability: "available" | "requires_configuration"; reason: MessageRef | null } {
  return config.securityEnabled && !config.accessToken
    ? { availability: "requires_configuration", reason: { key: "notifications.push.requiresConfiguration" } }
    : { availability: "available", reason: null };
}

export function isExpoPushToken(token: string): boolean {
  return /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(token) || /^[a-z\d]{8}-[a-z\d]{4}-[a-z\d]{4}-[a-z\d]{4}-[a-z\d]{12}$/i.test(token);
}

export type Renderer = (message: MessageRef, locale: "lv" | "en") => string;

/**
 * Builds one Expo message per device for a planned notification. The same `dedupeKey` travels in
 * `data`, so devices (and the in-app inbox) can collapse duplicates across devices.
 */
export function buildPushMessages(n: PlannedNotification, devices: readonly PushDevice[], render: Renderer, locale: "lv" | "en", now: Date = new Date()): ExpoPushMessage[] {
  const expiration = n.expiresAt ? Math.floor(Date.parse(n.expiresAt) / 1000) : undefined;
  return devices
    .filter((d) => isExpoPushToken(d.token))
    .map((d) => ({
      to: d.token,
      title: render(n.title, locale),
      body: render(n.body, locale),
      data: { ...n.data, dedupeKey: n.dedupeKey, deepLink: n.deepLink, category: n.category, group: n.group },
      sound: "default",
      priority: n.priority === "high" ? "high" : "default",
      channelId: n.category,
      categoryId: n.actions.join("_") || "open",
      ...(expiration && expiration > Math.floor(now.getTime() / 1000) ? { expiration } : {}),
    }));
}

export interface SendResult {
  tickets: Array<{ token: string; ticketId: string | null; error: string | null }>;
  invalidTokens: string[];
  /** Messages that should be retried later (rate limit / transient errors). */
  retry: ExpoPushMessage[];
}

export interface ReceiptResult {
  delivered: string[];
  failed: Array<{ ticketId: string; error: string }>;
  invalidTokens: string[];
}

export interface ExpoPushSenderOptions {
  config: PushConfig;
  fetch?: FetchLike;
  /** Called for every token Expo reports as DeviceNotRegistered — delete it from push_tokens. */
  onInvalidToken?: (token: string) => Promise<void> | void;
}

export class ExpoPushSender {
  private readonly fetchFn: FetchLike;
  constructor(private readonly options: ExpoPushSenderOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
  }

  private headers(): Record<string, string> {
    return {
      accept: "application/json",
      "accept-encoding": "gzip, deflate",
      "content-type": "application/json",
      ...(this.options.config.accessToken ? { authorization: `Bearer ${this.options.config.accessToken}` } : {}),
    };
  }

  async send(messages: readonly ExpoPushMessage[]): Promise<SendResult> {
    const result: SendResult = { tickets: [], invalidTokens: [], retry: [] };
    if (pushAvailability(this.options.config).availability !== "available") {
      result.retry.push(...messages);
      return result;
    }
    for (let i = 0; i < messages.length; i += SEND_BATCH) {
      const batch = messages.slice(i, i + SEND_BATCH);
      let res: Response;
      try {
        res = await this.fetchFn(EXPO_SEND_URL, { method: "POST", headers: this.headers(), body: JSON.stringify(batch) });
      } catch {
        result.retry.push(...batch);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        result.retry.push(...batch);
        continue;
      }
      const json = (await res.json().catch(() => null)) as { data?: ExpoTicket[]; errors?: unknown[] } | null;
      if (!res.ok || !json?.data) {
        result.retry.push(...batch);
        continue;
      }
      json.data.forEach((ticket, idx) => {
        const msg = batch[idx]!;
        if (ticket.status === "ok") {
          result.tickets.push({ token: msg.to, ticketId: ticket.id, error: null });
          return;
        }
        const code = ticket.details?.error ?? "Unknown";
        result.tickets.push({ token: msg.to, ticketId: null, error: code });
        if (code === "DeviceNotRegistered") result.invalidTokens.push(msg.to);
        else if (code === "MessageRateExceeded") result.retry.push(msg);
      });
    }
    for (const t of result.invalidTokens) await this.options.onInvalidToken?.(t);
    return result;
  }

  /** Receipts should be fetched ~15 min after sending; `tokensByTicket` maps ticket → device token. */
  async getReceipts(tokensByTicket: ReadonlyMap<string, string>): Promise<ReceiptResult> {
    const out: ReceiptResult = { delivered: [], failed: [], invalidTokens: [] };
    const ids = [...tokensByTicket.keys()];
    for (let i = 0; i < ids.length; i += RECEIPT_BATCH) {
      const batch = ids.slice(i, i + RECEIPT_BATCH);
      const res = await this.fetchFn(EXPO_RECEIPTS_URL, { method: "POST", headers: this.headers(), body: JSON.stringify({ ids: batch }) });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => null)) as { data?: Record<string, { status: "ok" | "error"; message?: string; details?: { error?: string } }> } | null;
      for (const [id, receipt] of Object.entries(json?.data ?? {})) {
        if (receipt.status === "ok") out.delivered.push(id);
        else {
          const code = receipt.details?.error ?? "Unknown";
          out.failed.push({ ticketId: id, error: code });
          const token = tokensByTicket.get(id);
          if (code === "DeviceNotRegistered" && token) out.invalidTokens.push(token);
        }
      }
    }
    for (const t of out.invalidTokens) await this.options.onInvalidToken?.(t);
    return out;
  }
}
