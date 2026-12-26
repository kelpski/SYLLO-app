"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useToast } from "@syllo/ui";
import { isAiLimitReached, isProRequired } from "@/components/billing/pro-upgrade-card";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import type { Attachment, ChatMessage, Confirmation, MessageRef, StreamEvent } from "./types";

const PLAN_QUERY_ROOTS = ["tasks", "task", "calendar", "planning"] as const;

/** Conversation state and the streaming chat protocol: messages, tool activity, confirmations and undo. */
export function useAssistantChat({ available, online }: { available: boolean; online: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refreshConversations = useCallback(() => qc.invalidateQueries({ queryKey: ["ai-conversations"] }), [qc]);
  const invalidatePlanData = () => Promise.all(PLAN_QUERY_ROOTS.map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const errorText = (e: unknown) => {
    const info = apiErrorInfo(e);
    return t((info.details?.messageKey as string | undefined) ?? info.messageKey);
  };

  const openConversation = async (id: string) => {
    abortRef.current?.abort();
    setConversationId(id);
    setMessages([]);
    try {
      const res = await api.get<{ messages: Array<{ id: string; role: "user" | "assistant"; content: string }> }>(`/api/v1/ai/conversations/${id}`);
      setMessages(res.messages.map((m) => ({ id: m.id, role: m.role, text: m.content })));
    } catch (e) {
      toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
    }
  };

  const newChat = () => {
    abortRef.current?.abort();
    setConversationId(null);
    setMessages([]);
    setAttachments([]);
  };

  const stop = () => abortRef.current?.abort();

  const patchAssistant = (id: string, fn: (m: ChatMessage) => ChatMessage) => setMessages((list) => list.map((m) => (m.id === id ? fn(m) : m)));

  const applyEvent = (assistantId: string, e: StreamEvent) => {
    switch (e.type) {
      case "conversation":
        setConversationId(e.conversationId);
        if (e.created) void refreshConversations();
        break;
      case "text":
        patchAssistant(assistantId, (m) => ({ ...m, text: m.text + e.delta }));
        break;
      case "tool_call":
        patchAssistant(assistantId, (m) => ({ ...m, tools: [...(m.tools ?? []), { callId: e.callId, toolName: e.toolName, status: "running", summary: null, actionId: null, undoAvailable: false }] }));
        break;
      case "tool_result":
        patchAssistant(assistantId, (m) => ({
          ...m,
          tools: (m.tools ?? []).map((x) => (x.callId === e.callId ? { ...x, status: e.status, summary: e.summary, actionId: e.actionId, undoAvailable: e.undoAvailable } : x)),
        }));
        if (e.status === "executed") void qc.invalidateQueries({ queryKey: ["tasks"] });
        break;
      case "confirmation_required":
        patchAssistant(assistantId, (m) => ({
          ...m,
          tools: (m.tools ?? []).filter((x) => x.callId !== e.callId),
          confirmations: [...(m.confirmations ?? []), { actionId: e.actionId, toolName: e.toolName, preview: e.preview, token: e.confirmationToken, expiresAt: e.expiresAt, state: "pending" }],
        }));
        break;
      case "done":
        patchAssistant(assistantId, (m) => ({ ...m, text: m.text || e.text, streaming: false }));
        void refreshConversations();
        break;
      case "error":
        patchAssistant(assistantId, (m) => ({ ...m, streaming: false, error: t(e.messageKey) === e.messageKey ? t("ai.states.error") : t(e.messageKey) }));
        break;
    }
  };

  const send = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || streaming || !available || !online) return;
    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: "user", text, attachments };
    const assistantId = crypto.randomUUID();
    setMessages((list) => [...list, userMsg, { id: assistantId, role: "assistant", text: "", tools: [], confirmations: [], streaming: true }]);
    setInput("");
    setAttachments([]);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await api.stream<StreamEvent>(
        "/api/v1/ai/chat",
        { message: text, ...(conversationId ? { conversationId } : {}), ...(userMsg.attachments?.length ? { attachments: userMsg.attachments.map(({ storagePath, mimeType }) => ({ storagePath, mimeType })) } : {}) },
        (e) => applyEvent(assistantId, e),
        controller.signal,
      );
    } catch (e) {
      const info = apiErrorInfo(e);
      const key = (info.details?.messageKey as string | undefined) ?? info.messageKey;
      if (isAiLimitReached(e) || isProRequired(e)) patchAssistant(assistantId, (m) => ({ ...m, limitReached: true }));
      else patchAssistant(assistantId, (m) => ({ ...m, error: t(key) === key ? t(info.messageKey) : t(key) }));
    } finally {
      patchAssistant(assistantId, (m) => ({ ...m, streaming: false }));
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const decide = async (messageId: string, c: Confirmation, confirm: boolean) => {
    const set = (patch: Partial<Confirmation>) =>
      patchAssistant(messageId, (m) => ({ ...m, confirmations: (m.confirmations ?? []).map((x) => (x.actionId === c.actionId ? { ...x, ...patch } : x)) }));
    set({ state: "confirming" });
    try {
      if (!confirm) {
        await api.post(`/api/v1/ai/actions/${c.actionId}/decline`, { token: c.token });
        set({ state: "declined" });
        return;
      }
      const res = await api.post<{ status: string; summary?: MessageRef; undo?: unknown; actionId?: string }>(`/api/v1/ai/actions/${c.actionId}/confirm`, { token: c.token });
      set({ state: "done" });
      await invalidatePlanData();
      toast({
        title: res.summary ? t(res.summary.key, res.summary.params) : t("ai.confirmation.done"),
        variant: "success",
        undo: {
          label: t("planning.proposal.undo"),
          onUndo: () =>
            void api
              .post<{ message: MessageRef }>(`/api/v1/ai/actions/${c.actionId}/undo`)
              .then((r) => {
                toast({ title: t(r.message.key, r.message.params) });
                void invalidatePlanData();
              })
              .catch((e: unknown) => toast({ title: errorText(e), variant: "error" })),
        },
      });
    } catch (e) {
      set({ state: "failed", error: errorText(e) });
    }
  };

  const undoTool = async (actionId: string) => {
    try {
      const r = await api.post<{ message: MessageRef }>(`/api/v1/ai/actions/${actionId}/undo`);
      toast({ title: t(r.message.key, r.message.params) });
      await qc.invalidateQueries({ queryKey: ["tasks"] });
    } catch (e) {
      toast({ title: errorText(e), variant: "error" });
    }
  };

  return {
    conversationId,
    messages,
    input,
    setInput,
    attachments,
    setAttachments,
    streaming,
    openConversation,
    newChat,
    stop,
    send,
    decide,
    undoTool,
    refreshConversations,
  };
}

export type AssistantChat = ReturnType<typeof useAssistantChat>;
