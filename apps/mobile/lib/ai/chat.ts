/**
 * Zerrlo AI client: streams `POST /api/v1/ai/chat` with `expo/fetch` (WHATWG streaming body in
 * Hermes — RN's built-in fetch cannot stream), plus confirmation and conversation endpoints.
 */
import { fetch as expoFetch } from "expo/fetch";

import { api, ApiError, isOnline } from "../api";
import { errorFromResponse } from "../apiErrors";
import { env } from "../env";
import { getAccessToken } from "../supabase";
import { uploadDirect } from "../uploads/direct";
import { base64ByteLength, isUseDirectUpload, shouldUseDirectUpload } from "../uploads/plan";
import { createSseParser, type ChatEvent } from "./sse";

export interface ChatImage {
  mimeType: string;
  base64: string;
  /** Local file, used when the image must go through a direct upload. */
  uri?: string;
}

interface ChatAttachment {
  storagePath: string;
  mimeType: string;
}

async function stage(images: ChatImage[]): Promise<ChatAttachment[]> {
  const out: ChatAttachment[] = [];
  for (const [i, img] of images.entries()) {
    if (!img.uri) throw new ApiError("validation_failed", "Image is too large to send.", 422, { reason: "file_too_large" });
    out.push(await uploadDirect("chat_image", { uri: img.uri, name: `chat-image-${i + 1}`, mimeType: img.mimeType }));
  }
  return out;
}

/** Sends the turn inline when small; over 3.5 MB (or on `use_direct_upload`) images go via `/uploads`. */
export async function sendChat(opts: SendChatOptions): Promise<void> {
  const images = opts.images ?? [];
  const inlineBytes = images.reduce((n, i) => n + base64ByteLength(i.base64) * (4 / 3), 0);
  if (images.length && shouldUseDirectUpload(inlineBytes)) return streamChat(opts, { attachments: await stage(images) });
  try {
    return await streamChat(opts, { images });
  } catch (e) {
    if (images.length && isUseDirectUpload(e)) return streamChat(opts, { attachments: await stage(images) });
    throw e;
  }
}

export interface SendChatOptions {
  conversationId?: string | null;
  message: string;
  images?: ChatImage[];
  locale: "lv" | "en";
  signal?: AbortSignal;
  onEvent: (e: ChatEvent) => void;
}

async function streamChat(opts: SendChatOptions, media: { images?: ChatImage[]; attachments?: ChatAttachment[] }): Promise<void> {
  if (!env.apiUrl) throw new ApiError("requires_configuration", "EXPO_PUBLIC_API_URL is not set.");
  const token = await getAccessToken();
  if (!token) throw new ApiError("unauthorized", "Signed out.", 401);
  let res: Awaited<ReturnType<typeof expoFetch>>;
  try {
    res = await expoFetch(`${env.apiUrl}/api/v1/ai/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        conversationId: opts.conversationId ?? undefined,
        message: opts.message,
        locale: opts.locale,
        images: media.images?.length ? media.images.map((i) => ({ mimeType: i.mimeType, data: i.base64 })) : undefined,
        attachments: media.attachments?.length ? media.attachments : undefined,
      }),
      signal: opts.signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    throw new ApiError((await isOnline()) ? "unavailable" : "offline", "The Zerrlo server could not be reached.");
  }
  if (!res.ok) {
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    throw errorFromResponse(res.status, body, res.headers);
  }
  const parser = createSseParser(opts.onEvent);
  const reader = res.body?.getReader();
  if (!reader) {
    parser.push(await res.text());
    parser.end();
    return;
  }
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.end();
}

export const aiActions = {
  confirm: (id: string, token: string) => api.post<unknown>(`/ai/actions/${encodeURIComponent(id)}/confirm`, { token }),
  decline: (id: string) => api.post<unknown>(`/ai/actions/${encodeURIComponent(id)}/decline`),
  undo: (id: string) => api.post<unknown>(`/ai/actions/${encodeURIComponent(id)}/undo`),
};

export interface ConversationSummary {
  id: string;
  title: string | null;
  updated_at?: string;
  updatedAt?: string;
}

export const conversations = {
  list: (search?: string) => api.get<ConversationSummary[] | { conversations: ConversationSummary[] }>("/ai/conversations", { query: { search: search || undefined } }),
  rename: (id: string, title: string) => api.patch<unknown>(`/ai/conversations/${encodeURIComponent(id)}`, { title }),
  remove: (id: string) => api.delete<unknown>(`/ai/conversations/${encodeURIComponent(id)}`),
};
