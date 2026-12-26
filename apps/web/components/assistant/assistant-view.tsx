"use client";

import { MessageSquarePlus, PanelRightClose, PanelRightOpen, WifiOff } from "lucide-react";
import { useState } from "react";
import { AiGlyph, Button, IconButton } from "@syllo/ui";
import { useOnline } from "@/components/shell/offline";
import { useT } from "@/lib/i18n/client";
import { Composer } from "./chat/composer";
import { ConversationSidebar } from "./chat/conversation-sidebar";
import { DocumentsPanel } from "./chat/documents-panel";
import { AssistantUnavailable, ChatWelcome, MessageList } from "./chat/message-list";
import { useAssistantChat } from "./chat/use-assistant-chat";

export function AssistantView({ aiConfigured, serverConfigured }: { aiConfigured: boolean; serverConfigured: boolean }) {
  const t = useT();
  const online = useOnline();
  const available = aiConfigured && serverConfigured;
  const chat = useAssistantChat({ available, online });
  const [docsOpen, setDocsOpen] = useState(false);

  return (
    <div className="mx-auto flex h-[calc(100dvh-7.5rem)] max-w-[1500px] gap-4" data-testid="assistant">
      <ConversationSidebar
        serverConfigured={serverConfigured}
        activeId={chat.conversationId}
        onOpen={(id) => void chat.openConversation(id)}
        onNewChat={chat.newChat}
        onDeleted={(id) => {
          if (chat.conversationId === id) chat.newChat();
        }}
        refreshConversations={chat.refreshConversations}
      />

      <section className="flex min-w-0 flex-1 flex-col rounded-2xl border border-border bg-card" aria-label={t("ai.assistantTitle")}>
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <AiGlyph className="size-5" />
          <h1 className="text-h4">{t("ai.assistantTitle")}</h1>
          <Button variant="ghost" size="sm" className="ml-auto lg:hidden" leadingIcon={<MessageSquarePlus />} onClick={chat.newChat}>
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
          {!available ? (
            <AssistantUnavailable />
          ) : chat.messages.length === 0 ? (
            <ChatWelcome online={online} onPrompt={(text) => void chat.send(text)} />
          ) : (
            <MessageList messages={chat.messages} onUndoTool={(id) => void chat.undoTool(id)} onDecide={(messageId, c, ok) => void chat.decide(messageId, c, ok)} />
          )}
        </div>

        {available ? <Composer chat={chat} online={online} /> : null}
      </section>

      {docsOpen ? <DocumentsPanel attachments={chat.attachments} setAttachments={chat.setAttachments} /> : null}
    </div>
  );
}
