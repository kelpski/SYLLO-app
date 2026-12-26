"use client";

import { ArrowUp, FileText, ImagePlus, Mic, MicOff, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import { Badge, IconButton, Spinner, Textarea, cn, useToast } from "@syllo/ui";
import { useUserId } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useLocale, useT } from "@/lib/i18n/client";
import { ATTACH_TYPES, MAX_ATTACHMENTS, MAX_ATTACH_BYTES } from "./types";
import type { AssistantChat } from "./use-assistant-chat";
import { useVoiceInput } from "./use-voice-input";

/** Message box with attachments (uploaded to private storage), dictation, send and stop. */
export function Composer({ chat, online }: { chat: AssistantChat; online: boolean }) {
  const t = useT();
  const locale = useLocale();
  const db = useSupabase();
  const userId = useUserId();
  const { toast } = useToast();
  const { input, setInput, attachments, setAttachments, streaming, send, stop } = chat;
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const voice = useVoiceInput({ locale, input, setInput });

  const upload = async (files: FileList | null) => {
    if (!files?.length || !userId) return;
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, MAX_ATTACHMENTS - attachments.length)) {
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

  return (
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
        <IconButton type="button" label={t("ai.composer.attach")} disabled={uploading || attachments.length >= MAX_ATTACHMENTS || !online} onClick={() => fileRef.current?.click()}>
          {uploading ? <Spinner className="size-4" /> : <ImagePlus />}
        </IconButton>
        {voice.supported ? (
          <IconButton type="button" label={t("ai.composer.voice")} aria-pressed={voice.listening} onClick={voice.toggle} className={cn(voice.listening && "text-urgent-text")}>
            {voice.listening ? <MicOff /> : <Mic />}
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
          <IconButton type="button" label={t("ai.composer.stop")} onClick={stop}>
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
  );
}
