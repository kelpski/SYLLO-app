"use client";

import { CheckCircle2, FileText, ImagePlus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { AiGlyph, Badge, Button, Card, Spinner, cn } from "@syllo/ui";
import { ProUpgradeCard } from "@/components/billing/pro-upgrade-card";
import { useT } from "@/lib/i18n/client";
import { MathMarkdown } from "../math-markdown-lazy";
import { ConfirmationCard } from "./confirmation-card";
import { SUGGESTED, type ChatMessage, type Confirmation } from "./types";

export function AssistantUnavailable() {
  const t = useT();
  return (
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
  );
}

/** First screen of a new chat: greeting plus one-tap suggested prompts. */
export function ChatWelcome({ online, onPrompt }: { online: boolean; onPrompt: (text: string) => void }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-2xl space-y-6 pt-6 text-center">
      <AiGlyph className="mx-auto size-10" />
      <div>
        <p className="text-h3">{t("assistantWeb.hello")}</p>
        <p className="text-body text-foreground-secondary">{t("assistantWeb.helloHint")}</p>
      </div>
      <div className="grid gap-2 text-left sm:grid-cols-2" aria-label={t("ai.suggestedPrompts.title")}>
        {SUGGESTED.map((k) => (
          <button key={k} type="button" disabled={!online} onClick={() => onPrompt(t(`ai.suggestedPrompts.${k}`))} className="rounded-[14px] border border-border px-4 py-3 text-small hover:border-ai/40 hover:bg-ai-soft/40 disabled:opacity-50">
            {t(`ai.suggestedPrompts.${k}`)}
          </button>
        ))}
      </div>
      <p className="text-caption text-foreground-muted">{t("ai.disclaimers.general")}</p>
    </div>
  );
}

export function MessageList({
  messages,
  onUndoTool,
  onDecide,
}: {
  messages: ChatMessage[];
  onUndoTool: (actionId: string) => void;
  onDecide: (messageId: string, c: Confirmation, confirm: boolean) => void;
}) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);

  return (
    <ol className="mx-auto max-w-3xl space-y-6">
      {messages.map((m) => (
        <li key={m.id} className={cn("flex gap-3", m.role === "user" && "justify-end")}>
          {m.role === "assistant" ? <AiGlyph className="mt-1 size-6 shrink-0" /> : null}
          <div className={cn("min-w-0 space-y-3", m.role === "user" ? "max-w-[80%] rounded-2xl bg-primary px-4 py-2.5 text-primary-foreground" : "flex-1")}>
            {m.role === "user" ? <UserMessageBody m={m} /> : <AssistantMessageBody m={m} onUndoTool={onUndoTool} onDecide={(c, ok) => onDecide(m.id, c, ok)} />}
          </div>
        </li>
      ))}
      <div ref={endRef} />
    </ol>
  );
}

function UserMessageBody({ m }: { m: ChatMessage }) {
  return (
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
  );
}

function AssistantMessageBody({ m, onUndoTool, onDecide }: { m: ChatMessage; onUndoTool: (actionId: string) => void; onDecide: (c: Confirmation, confirm: boolean) => void }) {
  const t = useT();
  return (
    <>
      {m.tools?.map((tool) => (
        <div key={tool.callId} className="flex items-center gap-2 text-small text-foreground-secondary">
          {tool.status === "running" ? <Spinner className="size-3.5" /> : <CheckCircle2 aria-hidden className="size-3.5 text-success-text" />}
          <span>{tool.summary ? t(tool.summary.key, tool.summary.params) : t(`assistantWeb.tools.${tool.toolName}`)}</span>
          {tool.undoAvailable && tool.actionId ? (
            <Button size="sm" variant="link" onClick={() => onUndoTool(tool.actionId!)}>
              {t("planning.proposal.undo")}
            </Button>
          ) : null}
        </div>
      ))}
      {m.text ? <MathMarkdown text={m.text} /> : m.streaming ? <p className="text-small text-foreground-muted">{t("ai.thinking")}</p> : null}
      {m.confirmations?.map((c) => (
        <ConfirmationCard key={c.actionId} c={c} onDecide={(ok) => onDecide(c, ok)} />
      ))}
      {m.limitReached ? <ProUpgradeCard feature="assistant" limit /> : null}
      {m.error ? (
        <p role="alert" className="rounded-[12px] bg-urgent-soft px-3 py-2 text-small text-urgent-text">
          {m.error}
        </p>
      ) : null}
    </>
  );
}
