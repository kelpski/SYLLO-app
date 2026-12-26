"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  CalendarClock,
  Check,
  CheckCircle2,
  FileText,
  ImagePlus,
  ListChecks,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Search,
  Sparkles,
  Square,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AiGlyph,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  ScrollArea,
  Skeleton,
  Spinner,
  Textarea,
  cn,
  useToast,
} from "@syllo/ui";
import { useOnline } from "@/components/shell/offline";
import { api, apiErrorInfo } from "@/lib/api/client";
import { useQuery, useUserId } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useFormat } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n/client";
import { useNow } from "@/lib/use-now";
import { isAiLimitReached, isProRequired, ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { MathMarkdown } from "./math-markdown-lazy";
import { withContentKeys } from "@syllo/utils";

// ── types (mirror of @syllo/api ChatStreamEvent) ─────────────────────────────

interface MessageRef {
  key: string;
  params?: Record<string, string | number>;
}
interface PreviewChange {
  kind: "create" | "update" | "delete" | "move" | "complete";
  entity: string;
  entityId: string | null;
  label: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}
type StreamEvent =
  | { type: "conversation"; conversationId: string; title: string | null; created: boolean }
  | { type: "text"; delta: string }
  | { type: "tool_call"; callId: string; toolName: string }
  | { type: "tool_result"; callId: string; toolName: string; status: string; summary: MessageRef | null; actionId: string | null; undoAvailable: boolean }
  | {
      type: "confirmation_required";
      callId: string;
      actionId: string;
      toolName: string;
      preview: { summary: MessageRef; changes: PreviewChange[]; impact: { affectedItems: number; deletions: number; deadlineChanges: number; protectedCommitments: number } };
      confirmationToken: string;
      expiresAt: string;
    }
  | { type: "done"; messageId: string | null; text: string; stopReason: string }
  | { type: "error"; code: string; messageKey: string; retryable: boolean };

interface ToolActivity {
  callId: string;
  toolName: string;
  status: "running" | string;
  summary: MessageRef | null;
  actionId: string | null;
  undoAvailable: boolean;
}
interface Confirmation {
  actionId: string;
  toolName: string;
  preview: Extract<StreamEvent, { type: "confirmation_required" }>["preview"];
  token: string;
  expiresAt: string;
  state: "pending" | "confirming" | "done" | "declined" | "failed";
  error?: string;
}
interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: Attachment[];
  tools?: ToolActivity[];
  confirmations?: Confirmation[];
  error?: string;
  /** Free plan quota reached → upgrade card instead of an error. */
  limitReached?: boolean;
  streaming?: boolean;
}
interface Attachment {
  storagePath: string;
  mimeType: string;
  name: string;
}
interface Conversation {
  id: string;
  title: string | null;
  last_message_at: string | null;
}
interface DocumentRow {
  id: string;
  title: string;
  storage_path: string | null;
  mime_type: string | null;
  processing_status: string;
}

const SUGGESTED = ["planToday", "planWeek", "addHomework", "freeTime", "explainTopic", "quizMe", "prepareTest", "summarise"] as const;
const ATTACH_TYPES = ["image/png", "image/jpeg", "image/webp", "image/heic", "text/plain", "text/markdown"];
const MAX_ATTACH_BYTES = 10 * 1024 * 1024;

const convKey = (search: string) => ["ai-conversations", search] as const;

// ── voice input (Web Speech API; hidden where unsupported) ───────────────────

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
function speechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
const noop = () => () => {};
function useSpeechSupported() {
  return useSyncExternalStore(noop, () => speechCtor() !== null, () => false);
}

// ── component ───────────────────────────────────────────────────────────────

export function AssistantView({ aiConfigured, serverConfigured }: { aiConfigured: boolean; serverConfigured: boolean }) {
  const t = useT();
  const locale = useLocale();
  const f = useFormat();
  const online = useOnline();
  const db = useSupabase();
  const userId = useUserId();
  const qc = useQueryClient();
  const { toast } = useToast();
  const speechSupported = useSpeechSupported();

  const [search, setSearch] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [listening, setListening] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const available = aiConfigured && serverConfigured;

  const conversations = useQuery({
    queryKey: convKey(search),
    queryFn: () => api.get<{ conversations: Conversation[] }>(`/api/v1/ai/conversations${search ? `?search=${encodeURIComponent(search)}` : ""}`),
    enabled: serverConfigured,
  });
  const documents = useQuery({
    queryKey: ["assistant-documents"],
    queryFn: async () => {
      const { data, error } = await db.from("documents").select("id, title, storage_path, mime_type, processing_status").is("deleted_at", null).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as DocumentRow[];
    },
    enabled: docsOpen,
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);

  const refreshConversations = useCallback(() => qc.invalidateQueries({ queryKey: ["ai-conversations"] }), [qc]);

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

  const patchAssistant = (id: string, fn: (m: ChatMessage) => ChatMessage) => setMessages((list) => list.map((m) => (m.id === id ? fn(m) : m)));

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
        (e) => {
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
        },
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
      await Promise.all(["tasks", "task", "calendar", "planning"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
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
                void Promise.all(["tasks", "task", "calendar", "planning"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
              })
              .catch((e: unknown) => toast({ title: t((apiErrorInfo(e).details?.messageKey as string) ?? apiErrorInfo(e).messageKey), variant: "error" })),
        },
      });
    } catch (e) {
      const info = apiErrorInfo(e);
      set({ state: "failed", error: t((info.details?.messageKey as string | undefined) ?? info.messageKey) });
    }
  };

  const undoTool = async (actionId: string) => {
    try {
      const r = await api.post<{ message: MessageRef }>(`/api/v1/ai/actions/${actionId}/undo`);
      toast({ title: t(r.message.key, r.message.params) });
      await qc.invalidateQueries({ queryKey: ["tasks"] });
    } catch (e) {
      const info = apiErrorInfo(e);
      toast({ title: t((info.details?.messageKey as string | undefined) ?? info.messageKey), variant: "error" });
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length || !userId) return;
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 4 - attachments.length)) {
        if (!ATTACH_TYPES.includes(file.type)) {
          toast({ title: t("assistantWeb.attachType"), variant: "warning" });
          continue;
        }
        if (file.size > MAX_ATTACH_BYTES) {
          toast({ title: t("import.errors.fileTooLarge", { maxMb: 10 }), variant: "warning" });
          continue;
        }
        const safe = file.name.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-60);
        const path = `${userId}/assistant/${crypto.randomUUID()}-${safe}`;
        const { error } = await db.storage.from("attachments").upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        setAttachments((a) => [...a, { storagePath: `attachments/${path}`, mimeType: file.type, name: file.name }]);
      }
    } catch {
      toast({ title: t("assistantWeb.uploadFailed"), variant: "error" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const toggleVoice = () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = locale === "lv" ? "lv-LV" : "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    const base = input ? `${input.trimEnd()} ` : "";
    rec.onresult = (e) => {
      const transcript = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? "")
        .join("");
      setInput(base + transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const rename = useMutation({
    mutationFn: (v: { id: string; title: string }) => api.patch(`/api/v1/ai/conversations/${v.id}`, { title: v.title }),
    onSuccess: () => {
      setRenaming(null);
      void refreshConversations();
    },
  });

  const attachDocument = (d: DocumentRow) => {
    if (!d.storage_path) return;
    const storagePath = `documents/${d.storage_path}`;
    if (attachments.some((a) => a.storagePath === storagePath)) return;
    setAttachments((a) => [...a, { storagePath, mimeType: d.mime_type ?? "application/pdf", name: d.title }].slice(0, 4));
  };

  // ── render ────────────────────────────────────────────────────────────────

  const unavailable = !available ? (
    <Card variant="muted" padding="lg" className="mx-auto max-w-xl space-y-3 text-center" data-testid="assistant-unavailable">
      <Sparkles aria-hidden className="mx-auto size-8 text-ai-text" />
      <p className="text-h4">{t("ai.states.notConfigured")}</p>
      <p className="text-small text-foreground-secondary">{t("assistantWeb.unavailableHint")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href="/assignments">{t("assistantWeb.altAssignments")}</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/import">{t("assistantWeb.altImport")}</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link href="/calendar?view=workload">{t("assistantWeb.altPlan")}</Link>
        </Button>
      </div>
    </Card>
  ) : null;

  return (
    <div className="mx-auto flex h-[calc(100dvh-7.5rem)] max-w-[1500px] gap-4" data-testid="assistant">
      {/* Conversation list */}
      <aside className="hidden w-64 shrink-0 flex-col gap-3 lg:flex" aria-label={t("assistantWeb.conversations")}>
        <Button variant="outline" leadingIcon={<MessageSquarePlus />} onClick={newChat}>
          {t("ai.composer.newChat")}
        </Button>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("assistantWeb.searchChats")} aria-label={t("assistantWeb.searchChats")} className="pl-9" />
        </div>
        <ScrollArea className="min-h-0 flex-1">
          {conversations.isPending && serverConfigured ? (
            <div className="space-y-2">
              <Skeleton className="h-9" />
              <Skeleton className="h-9" />
            </div>
          ) : (conversations.data?.conversations ?? []).length === 0 ? (
            <p className="px-2 py-4 text-small text-foreground-muted">{search ? t("assistantWeb.noMatches") : t("assistantWeb.noChats")}</p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.data!.conversations.map((c) => (
                <li key={c.id} className="group">
                  {renaming?.id === c.id ? (
                    <form
                      className="flex gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (renaming.title.trim()) rename.mutate({ id: c.id, title: renaming.title.trim() });
                      }}
                    >
                      <Input autoFocus value={renaming.title} maxLength={120} onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} aria-label={t("assistantWeb.rename")} className="h-8" />
                      <IconButton size="sm" type="submit" label={t("common.actions.save")}>
                        <Check />
                      </IconButton>
                      <IconButton size="sm" type="button" label={t("common.actions.cancel")} onClick={() => setRenaming(null)}>
                        <X />
                      </IconButton>
                    </form>
                  ) : (
                    <div className={cn("flex items-center rounded-[10px] hover:bg-hover", conversationId === c.id && "bg-primary-soft")}>
                      <button type="button" onClick={() => void openConversation(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                        <span className="block truncate text-small font-medium">{c.title || t("assistantWeb.untitled")}</span>
                        {c.last_message_at ? <span className="block text-caption text-foreground-muted">{f.date(c.last_message_at, "short")}</span> : null}
                      </button>
                      <IconButton size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" label={t("assistantWeb.rename")} onClick={() => setRenaming({ id: c.id, title: c.title ?? "" })}>
                        <Pencil />
                      </IconButton>
                      <IconButton size="sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" label={t("common.actions.delete")} onClick={() => setDeleting(c)}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </aside>

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col rounded-2xl border border-border bg-card" aria-label={t("ai.assistantTitle")}>
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <AiGlyph className="size-5" />
          <h1 className="text-h4">{t("ai.assistantTitle")}</h1>
          <Button variant="ghost" size="sm" className="ml-auto lg:hidden" leadingIcon={<MessageSquarePlus />} onClick={newChat}>
            {t("ai.composer.newChat")}
          </Button>
          <IconButton className="ml-auto hidden lg:inline-flex" label={docsOpen ? t("assistantWeb.hideDocs") : t("assistantWeb.showDocs")} onClick={() => setDocsOpen((o) => !o)}>
            {docsOpen ? <PanelRightClose /> : <PanelRightOpen />}
          </IconButton>
        </header>

        {!online ? (
          <p role="status" className="flex items-center gap-2 border-b border-border bg-warning-soft px-4 py-2 text-small text-warning-text">
            <WifiOff aria-hidden className="size-4" /> {t("ai.states.offline")}
          </p>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6" aria-live="polite">
          {unavailable ? (
            unavailable
          ) : messages.length === 0 ? (
            <div className="mx-auto max-w-2xl space-y-6 pt-6 text-center">
              <AiGlyph className="mx-auto size-10" />
              <div>
                <p className="text-h3">{t("assistantWeb.hello")}</p>
                <p className="text-body text-foreground-secondary">{t("assistantWeb.helloHint")}</p>
              </div>
              <div className="grid gap-2 text-left sm:grid-cols-2" aria-label={t("ai.suggestedPrompts.title")}>
                {SUGGESTED.map((k) => (
                  <button key={k} type="button" disabled={!online} onClick={() => void send(t(`ai.suggestedPrompts.${k}`))} className="rounded-[14px] border border-border px-4 py-3 text-small hover:border-ai/40 hover:bg-ai-soft/40 disabled:opacity-50">
                    {t(`ai.suggestedPrompts.${k}`)}
                  </button>
                ))}
              </div>
              <p className="text-caption text-foreground-muted">{t("ai.disclaimers.general")}</p>
            </div>
          ) : (
            <ol className="mx-auto max-w-3xl space-y-6">
              {messages.map((m) => (
                <li key={m.id} className={cn("flex gap-3", m.role === "user" && "justify-end")}>
                  {m.role === "assistant" ? <AiGlyph className="mt-1 size-6 shrink-0" /> : null}
                  <div className={cn("min-w-0 space-y-3", m.role === "user" ? "max-w-[80%] rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground" : "flex-1")}>
                    {m.role === "user" ? (
                      <>
                        <p className="whitespace-pre-wrap text-body">{m.text}</p>
                        {m.attachments?.length ? (
                          <div className="flex flex-wrap gap-1">
                            {m.attachments.map((a) => (
                              <Badge key={a.storagePath} variant="secondary">
                                {a.mimeType.startsWith("image/") ? <ImagePlus /> : <FileText />} {a.name}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {m.tools?.map((tool) => (
                          <div key={tool.callId} className="flex items-center gap-2 text-small text-foreground-secondary">
                            {tool.status === "running" ? <Spinner className="size-3.5" /> : <CheckCircle2 aria-hidden className="size-3.5 text-success-text" />}
                            <span>{tool.summary ? t(tool.summary.key, tool.summary.params) : t(`assistantWeb.tools.${tool.toolName}`)}</span>
                            {tool.undoAvailable && tool.actionId ? (
                              <Button size="sm" variant="link" onClick={() => void undoTool(tool.actionId!)}>
                                {t("planning.proposal.undo")}
                              </Button>
                            ) : null}
                          </div>
                        ))}
                        {m.text ? <MathMarkdown text={m.text} /> : m.streaming ? <p className="text-small text-foreground-muted">{t("ai.thinking")}</p> : null}
                        {m.confirmations?.map((c) => (
                          <ConfirmationCard key={c.actionId} c={c} onDecide={(ok) => void decide(m.id, c, ok)} />
                        ))}
                        {m.limitReached ? <ProUpgradeCard feature="assistant" limit /> : null}
                        {m.error ? (
                          <p role="alert" className="rounded-[12px] bg-urgent-soft px-3 py-2 text-small text-urgent-text">
                            {m.error}
                          </p>
                        ) : null}
                      </>
                    )}
                  </div>
                </li>
              ))}
              <div ref={endRef} />
            </ol>
          )}
        </div>

        {/* Composer */}
        {available ? (
          <form
            className="border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {attachments.length ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((a) => (
                  <Badge key={a.storagePath} variant="outline" size="md">
                    {a.mimeType.startsWith("image/") ? <ImagePlus /> : <FileText />}
                    <span className="max-w-40 truncate">{a.name}</span>
                    <button type="button" aria-label={t("common.actions.remove")} onClick={() => setAttachments((list) => list.filter((x) => x !== a))}>
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : null}
            <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" hidden multiple accept={ATTACH_TYPES.join(",")} onChange={(e) => void upload(e.target.files)} />
              <IconButton type="button" label={t("ai.composer.attach")} disabled={uploading || attachments.length >= 4 || !online} onClick={() => fileRef.current?.click()}>
                {uploading ? <Spinner className="size-4" /> : <ImagePlus />}
              </IconButton>
              {speechSupported ? (
                <IconButton type="button" label={t("ai.composer.voice")} aria-pressed={listening} onClick={toggleVoice} className={cn(listening && "text-urgent-text")}>
                  {listening ? <MicOff /> : <Mic />}
                </IconButton>
              ) : null}
              <Textarea
                rows={1}
                value={input}
                maxLength={8000}
                placeholder={t("ai.composer.placeholder")}
                aria-label={t("ai.composer.placeholder")}
                className="max-h-40 min-h-10 flex-1 resize-none"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              {streaming ? (
                <IconButton type="button" label={t("ai.composer.stop")} onClick={() => abortRef.current?.abort()}>
                  <Square />
                </IconButton>
              ) : (
                <IconButton type="submit" variant="primary" label={t("ai.composer.send")} disabled={!input.trim() || !online}>
                  <ArrowUp />
                </IconButton>
              )}
            </div>
            <p className="mt-1.5 text-caption text-foreground-muted">{t("assistantWeb.privacy")}</p>
          </form>
        ) : null}
      </section>

      {/* Documents split view */}
      {docsOpen ? (
        <aside className="hidden w-80 shrink-0 flex-col rounded-2xl border border-border bg-card lg:flex" aria-label={t("assistantWeb.documents")} data-testid="assistant-docs">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-label">{t("assistantWeb.documents")}</p>
            <Link href="/study-materials" className="text-small font-medium text-primary-text hover:underline">
              {t("assistantWeb.openLibrary")}
            </Link>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {documents.isPending ? (
              <Skeleton className="h-20" />
            ) : (documents.data ?? []).length === 0 ? (
              <EmptyState size="sm" icon={<FileText />} title={t("assistantWeb.noDocs")} description={t("assistantWeb.noDocsHint")} />
            ) : (
              <ul className="space-y-1.5">
                {documents.data!.map((d) => {
                  const attached = attachments.some((a) => a.storagePath === `documents/${d.storage_path}`);
                  return (
                    <li key={d.id} className="flex items-center gap-2 rounded-[10px] border border-border px-3 py-2">
                      <FileText aria-hidden className="size-4 shrink-0 text-foreground-muted" />
                      <Link href={`/study-materials/${d.id}`} className="min-w-0 flex-1 truncate text-small hover:underline">
                        {d.title}
                      </Link>
                      <Button size="sm" variant={attached ? "secondary" : "ghost"} disabled={attached || !d.storage_path || d.processing_status !== "ready"} onClick={() => attachDocument(d)}>
                        {attached ? t("taskAi.added") : t("assistantWeb.useInChat")}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 text-caption text-foreground-muted">{t("assistantWeb.docsHint")}</p>
          </div>
        </aside>
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("assistantWeb.deleteTitle")}
        description={t("assistantWeb.deleteBody", { title: deleting?.title || t("assistantWeb.untitled") })}
        confirmLabel={t("common.actions.delete")}
        cancelLabel={t("common.actions.cancel")}
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api.delete(`/api/v1/ai/conversations/${deleting.id}`);
            if (conversationId === deleting.id) newChat();
            void refreshConversations();
          } catch (e) {
            toast({ title: t(apiErrorInfo(e).messageKey), variant: "error" });
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}

/** Preview of a pending change with Confirm / Cancel. Task changes render as cards, sessions as a calendar preview. */
function ConfirmationCard({ c, onDecide }: { c: Confirmation; onDecide: (confirm: boolean) => void }) {
  const t = useT();
  const f = useFormat();
  const now = useNow();
  const expired = c.state === "pending" && Date.parse(c.expiresAt) < now.getTime();
  const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v : null);
  return (
    <Card variant="ai" padding="md" className="space-y-3" data-testid="ai-confirmation">
      <div className="flex items-start gap-2">
        <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-ai-text" />
        <div>
          <p className="text-label">{t("ai.confirmation.title")}</p>
          <p className="text-body">{t(c.preview.summary.key, c.preview.summary.params)}</p>
        </div>
      </div>
      <ul className="space-y-1.5">
        {withContentKeys(c.preview.changes.slice(0, 8), (ch) => `${ch.kind}:${ch.entity}:${ch.entityId ?? ""}:${ch.label}`).map(({ key, item: ch }) => {
          const after = ch.after ?? {};
          const start = iso(after.start) ?? iso((after as { to?: { start?: string } }).to?.start);
          const due = typeof after.dueDate === "string" ? after.dueDate : typeof after.due_date === "string" ? after.due_date : null;
          return (
            <li key={key} className="flex items-center gap-3 rounded-[12px] border border-border bg-card px-3 py-2">
              {ch.entity === "study_session" || ch.entity === "event" ? <CalendarClock aria-hidden className="size-4 text-foreground-muted" /> : <ListChecks aria-hidden className="size-4 text-foreground-muted" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-small font-medium">{ch.label}</p>
                <p className="text-caption text-foreground-muted">
                  {t(`assistantWeb.change.${ch.kind}`)}
                  {start ? ` · ${f.date(start, "short")} ${f.time(start)}` : due ? ` · ${f.dueLabel(due, due)}` : ""}
                </p>
              </div>
              {ch.entity === "task" && ch.entityId ? (
                <Link href={`/assignments?task=${ch.entityId}`} className="text-caption font-medium text-primary-text hover:underline">
                  {t("planWeb.openTask")}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {c.preview.impact.deletions || c.preview.impact.deadlineChanges || c.preview.impact.protectedCommitments ? (
        <p className="text-caption text-warning-text">
          {[
            c.preview.impact.deletions ? t("assistantWeb.impact.deletions", { count: c.preview.impact.deletions }) : null,
            c.preview.impact.deadlineChanges ? t("assistantWeb.impact.deadlines", { count: c.preview.impact.deadlineChanges }) : null,
            c.preview.impact.protectedCommitments ? t("assistantWeb.impact.protected", { count: c.preview.impact.protectedCommitments }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {c.state === "pending" && !expired ? (
        <div className="flex gap-2">
          <Button size="sm" variant="ai" onClick={() => onDecide(true)}>
            {t("ai.confirmation.confirm")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onDecide(false)}>
            {t("ai.confirmation.cancel")}
          </Button>
        </div>
      ) : c.state === "confirming" ? (
        <Spinner className="size-4" />
      ) : (
        <p className="text-small text-foreground-secondary">
          {c.state === "done" ? t("ai.confirmation.done") : c.state === "declined" ? t("ai.confirmation.cancelled") : c.state === "failed" ? c.error : t("ai.confirmation.expired")}
        </p>
      )}
    </Card>
  );
}
