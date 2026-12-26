/**
 * Werloo AI: streaming chat (markdown), suggested prompts, image questions (camera / library),
 * dictation where available, confirmation cards for actions (nothing changes until you confirm;
 * undo afterwards) and conversation history (search / rename / delete).
 */
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams } from "expo-router";
import { Camera, History, ImagePlus, Mic, Plus, Send, Square, Trash, X } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Markdown } from "@/components/ai/Markdown";
import { apiErrorKind } from "@/components/common/ApiStateNotice";
import { TAB_BAR_CLEARANCE } from "@/components/layout/Screen";
import { Button, Card, EmptyState, IconButton, Sheet, Text, useToast, type SheetRef } from "@/components/ui";
import { isApiError } from "@/lib/api";
import { aiActions, conversations, sendChat, type ChatImage, type ConversationSummary } from "@/lib/ai/chat";
import { impactNotes, normalizePreview, type ChatEvent, type MessageRef } from "@/lib/ai/sse";
import { speechModule } from "@/lib/ai/voice";
import { invalidate } from "@/lib/data/queryBus";
import { env } from "@/lib/env";
import { haptics } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useSyncStatus } from "@/lib/offline/OfflineProvider";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

type Confirmation = Extract<ChatEvent, { type: "confirmation_required" }> & { state: "pending" | "confirmed" | "declined" | "working" | "error"; error?: string };
interface ToolLine {
  callId: string;
  toolName: string;
  status: string;
  summary: MessageRef | null;
  actionId: string | null;
  undoAvailable: boolean;
  undone?: boolean;
}
interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  image?: string;
  tools: ToolLine[];
  confirmations: Confirmation[];
  error?: string;
}

const PROMPTS = ["planToday", "planWeek", "prepareTest", "freeTime", "addHomework", "explainTopic", "quizMe", "summarise"] as const;

function errorKey(e: unknown): string {
  const kind = apiErrorKind(e);
  if (kind === "offline") return "ai.states.offline";
  if (kind === "requires_configuration") return "ai.states.notConfigured";
  if (kind === "unavailable") return "ai.states.unavailable";
  if (kind === "rate_limited") return "ai.errors.rateLimited";
  if (kind === "subscription_required") return "ai.states.limitReachedPro";
  if (isApiError(e) && e.code === "forbidden") return "ai.states.disabled";
  return "ai.states.error";
}

export default function Assistant() {
  const params = useLocalSearchParams<{ prompt?: string }>();
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const sync = useSyncStatus();
  const toast = useToast();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<(ChatImage & { uri: string }) | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [listening, setListening] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const historySheet = useRef<SheetRef>(null);
  const voice = speechModule();

  useEffect(() => {
    if (params.prompt) setInput(params.prompt);
  }, [params.prompt]);

  useEffect(() => {
    if (!voice) return;
    const r = voice.addListener("result", (e) => {
      const ev = e as { results?: { transcript: string }[]; isFinal?: boolean };
      const text = ev.results?.[0]?.transcript;
      if (text) setInput(text);
    });
    const end = voice.addListener("end", () => setListening(false));
    return () => {
      r.remove();
      end.remove();
    };
  }, [voice]);

  const patchLast = (fn: (m: Msg) => Msg) => setMessages((list) => list.map((m, i) => (i === list.length - 1 ? fn(m) : m)));

  const send = async (text = input) => {
    const clean = text.trim();
    if ((!clean && !image) || streaming) return;
    haptics.tap();
    const userMsg: Msg = { id: `u${Date.now()}`, role: "user", text: clean, image: image?.uri, tools: [], confirmations: [] };
    setMessages((m) => [...m, userMsg, { id: `a${Date.now()}`, role: "assistant", text: "", tools: [], confirmations: [] }]);
    setInput("");
    const img = image;
    setImage(null);
    setStreaming(true);
    abort.current = new AbortController();
    try {
      await sendChat({
        conversationId,
        message: clean,
        images: img ? [{ mimeType: img.mimeType, base64: img.base64, uri: img.uri }] : undefined,
        locale,
        signal: abort.current.signal,
        onEvent: (e) => {
          if (e.type === "conversation") setConversationId(e.conversationId);
          else if (e.type === "text") patchLast((m) => ({ ...m, text: m.text + e.delta }));
          else if (e.type === "tool_call") patchLast((m) => ({ ...m, tools: [...m.tools, { callId: e.callId, toolName: e.toolName, status: "running", summary: null, actionId: null, undoAvailable: false }] }));
          else if (e.type === "tool_result") {
            patchLast((m) => ({ ...m, tools: m.tools.some((x) => x.callId === e.callId) ? m.tools.map((x) => (x.callId === e.callId ? { ...x, ...e } : x)) : [...m.tools, { ...e }] }));
            // An action the server applied without asking (low impact): refresh data so it shows up.
            if (e.actionId) invalidate("tasks", "events", "sessions", "subtasks");
          } else if (e.type === "confirmation_required")
            // Every mutation that needs consent (incl. all turns with images) gets a card; nothing
            // changes until Confirm. Preview is normalised so a partial payload can't crash render.
            patchLast((m) => ({ ...m, confirmations: [...m.confirmations.filter((x) => x.actionId !== e.actionId), { ...e, preview: normalizePreview(e.preview), reasons: Array.isArray(e.reasons) ? e.reasons : [], state: "pending" }] }));
          else if (e.type === "error") patchLast((m) => ({ ...m, error: e.messageKey || (e.code ? `ai.errors.${e.code}` : "ai.states.error") }));
          scroll.current?.scrollToEnd({ animated: true });
        },
      });
    } catch (e) {
      if (!abort.current?.signal.aborted) patchLast((m) => ({ ...m, error: errorKey(e) }));
      else patchLast((m) => ({ ...m, error: "ai.errors.aborted" }));
    } finally {
      setStreaming(false);
      abort.current = null;
    }
  };

  const undoTool = (msgId: string, tool: ToolLine) => {
    if (!tool.actionId) return;
    void aiActions
      .undo(tool.actionId)
      .then(() => {
        invalidate("tasks", "events", "sessions", "subtasks");
        setMessages((list) => list.map((m) => (m.id === msgId ? { ...m, tools: m.tools.map((x) => (x.callId === tool.callId ? { ...x, undone: true } : x)) } : m)));
      })
      .catch(() => toast.show({ message: t("ai.tools.undoFailed"), tone: "error" }));
  };

  const decide = async (msgId: string, c: Confirmation, confirm: boolean) => {
    if (confirm && c.state === "pending" && Date.parse(c.expiresAt) < Date.now()) {
      setMessages((list) => list.map((m) => (m.id === msgId ? { ...m, confirmations: m.confirmations.map((x) => (x.actionId === c.actionId ? { ...x, state: "error", error: "ai.confirmation.expired" } : x)) } : m)));
      return;
    }
    const setState = (state: Confirmation["state"], error?: string) =>
      setMessages((list) => list.map((m) => (m.id === msgId ? { ...m, confirmations: m.confirmations.map((x) => (x.actionId === c.actionId ? { ...x, state, error } : x)) } : m)));
    setState("working");
    try {
      if (confirm) {
        await aiActions.confirm(c.actionId, c.confirmationToken);
        setState("confirmed");
        invalidate("tasks", "events", "sessions", "subtasks");
        haptics.success();
        toast.show({
          message: t("ai.confirmation.done"),
          tone: "success",
          action: { label: t("common.actions.undo"), onPress: () => void aiActions.undo(c.actionId).then(() => invalidate("tasks", "events", "sessions")).catch(() => toast.show({ message: t("ai.tools.undoFailed"), tone: "error" })) },
        });
      } else {
        await aiActions.decline(c.actionId);
        setState("declined");
      }
    } catch (e) {
      setState("error", errorKey(e));
    }
  };

  const pickImage = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t("mobile.permissions.title"), t(camera ? "mobile.permissions.camera" : "mobile.permissions.photos"));
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const a = res.canceled ? null : res.assets[0];
    if (a?.base64) setImage({ uri: a.uri, base64: a.base64, mimeType: a.mimeType ?? "image/jpeg" });
  };

  const toggleVoice = async () => {
    if (!voice) return;
    if (listening) {
      voice.stop();
      setListening(false);
      return;
    }
    const p = await voice.requestPermissionsAsync();
    if (!p.granted) {
      Alert.alert(t("mobile.permissions.title"), t("mobile.permissions.microphone"));
      return;
    }
    voice.start({ lang: locale === "lv" ? "lv-LV" : "en-GB", interimResults: true, continuous: false });
    setListening(true);
  };

  const notConfigured = !env.apiUrl;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text variant="title2" style={{ flex: 1 }}>{t("ai.name")}</Text>
        <IconButton icon={History} accessibilityLabel={t("mobile.ai.history")} onPress={() => historySheet.current?.present()} />
        <IconButton icon={Plus} accessibilityLabel={t("ai.composer.newChat")} onPress={() => { setMessages([]); setConversationId(null); }} />
      </View>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        {notConfigured ? (
          <EmptyState icon={X} tone="warning" title={t("ai.states.notConfigured")} body={t("mobile.api.notConfiguredBody")} />
        ) : messages.length === 0 ? (
          <View style={{ gap: 12 }}>
            {!sync.online ? <Text variant="footnote" tone="warning">{t("ai.states.offline")}</Text> : null}
            <Text variant="overline" tone="muted">{t("ai.suggestedPrompts.title")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {PROMPTS.map((p) => (
                <Pressable key={p} accessibilityRole="button" onPress={() => void send(t(`ai.suggestedPrompts.${p}`))} style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: radii.lg, backgroundColor: colors.aiSoft }}>
                  <Text variant="callout" style={{ color: colors.aiText }}>{t(`ai.suggestedPrompts.${p}`)}</Text>
                </Pressable>
              ))}
            </View>
            <Text variant="caption" tone="subtle">{t("ai.disclaimers.general")}</Text>
          </View>
        ) : (
          messages.map((m) => (
            <View key={m.id} style={{ alignItems: m.role === "user" ? "flex-end" : "flex-start", gap: 8 }}>
              {m.role === "user" ? (
                <View style={{ maxWidth: "85%", padding: 12, borderRadius: radii.lg, backgroundColor: colors.primary, gap: 6 }}>
                  {m.image ? <Image source={{ uri: m.image }} style={{ width: 180, height: 180, borderRadius: radii.sm }} accessibilityIgnoresInvertColors /> : null}
                  {m.text ? <Text variant="body" style={{ color: colors.onPrimary }}>{m.text}</Text> : null}
                </View>
              ) : (
                <View style={{ maxWidth: "95%", gap: 8 }}>
                  {m.tools.map((tool) => (
                    <View key={tool.callId} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text variant="caption" tone="muted" style={{ flexShrink: 1 }}>
                        {tool.summary ? t(tool.summary.key, tool.summary.params) : t(tool.status === "running" ? "mobile.ai.toolRunning" : "mobile.ai.toolDone")}
                      </Text>
                      {tool.actionId && tool.undoAvailable && !tool.undone ? (
                        <Button title={t("common.actions.undo")} size="sm" variant="ghost" onPress={() => undoTool(m.id, tool)} />
                      ) : null}
                    </View>
                  ))}
                  {m.text ? <Markdown text={m.text} /> : !m.error && streaming ? <Text variant="body" tone="muted">{t("ai.thinking")}</Text> : null}
                  {m.confirmations.map((c) => (
                    <Card key={c.actionId} style={{ gap: 8, borderColor: colors.ai }}>
                      <Text variant="overline" style={{ color: colors.aiText }}>{t("ai.confirmation.title")}</Text>
                      <Text variant="bodyStrong">{t(c.preview.summary.key, c.preview.summary.params)}</Text>
                      {c.preview.changes.slice(0, 8).map((ch, i) => (
                        <View key={`${ch.entityId ?? "new"}-${i}`} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border }}>
                          <Text variant="footnote" numberOfLines={2}>{ch.label}</Text>
                          <Text variant="caption" tone="muted">{t(`mobile.ai.change.${ch.kind}`)}</Text>
                        </View>
                      ))}
                      {c.preview.changes.length > 8 ? <Text variant="caption" tone="muted">{t("mobile.ai.moreChanges", { count: c.preview.changes.length - 8 })}</Text> : null}
                      {impactNotes(c.preview.impact, c.reasons).map((n) => (
                        <Text key={n.key} variant="footnote" tone="warning">{t(n.key, n.params)}</Text>
                      ))}
                      <Text variant="caption" tone="subtle">{t("ai.confirmation.description")}</Text>
                      {c.state === "pending" || c.state === "working" ? (
                        <View style={{ flexDirection: "row", gap: 8 }}>
                          <Button title={t("ai.confirmation.confirm")} size="sm" loading={c.state === "working"} onPress={() => void decide(m.id, c, true)} />
                          <Button title={t("ai.confirmation.cancel")} size="sm" variant="ghost" onPress={() => void decide(m.id, c, false)} />
                        </View>
                      ) : (
                        <Text variant="footnote" tone={c.state === "confirmed" ? "success" : c.state === "error" ? "danger" : "muted"}>
                          {c.state === "confirmed" ? t("ai.confirmation.done") : c.state === "declined" ? t("ai.confirmation.cancelled") : t(c.error ?? "ai.tools.failed")}
                        </Text>
                      )}
                    </Card>
                  ))}
                  {m.error ? <Text variant="footnote" tone="danger">{t(m.error)}</Text> : null}
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
      <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: TAB_BAR_CLEARANCE - 20 + insets.bottom, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.background, gap: 8 }}>
        {image ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Image source={{ uri: image.uri }} style={{ width: 44, height: 44, borderRadius: radii.xs }} />
            <IconButton icon={X} size={32} accessibilityLabel={t("common.actions.remove")} onPress={() => setImage(null)} />
          </View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
          <IconButton icon={Camera} size={40} accessibilityLabel={t("mobile.ai.takePhoto")} onPress={() => void pickImage(true)} disabled={notConfigured} />
          <IconButton icon={ImagePlus} size={40} accessibilityLabel={t("ai.composer.attach")} onPress={() => void pickImage(false)} disabled={notConfigured} />
          <TextInput
            value={input}
            onChangeText={setInput}
            multiline
            editable={!notConfigured}
            placeholder={t("ai.composer.placeholder")}
            placeholderTextColor={colors.textSubtle}
            accessibilityLabel={t("ai.composer.placeholder")}
            style={[typeScale.body, { flex: 1, maxHeight: 120, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radii.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
          />
          {voice ? <IconButton icon={Mic} size={40} variant={listening ? "primary" : "plain"} accessibilityLabel={t("ai.composer.voice")} onPress={() => void toggleVoice()} /> : null}
          {streaming ? (
            <IconButton icon={Square} size={40} variant="filled" accessibilityLabel={t("ai.composer.stop")} onPress={() => abort.current?.abort()} />
          ) : (
            <IconButton icon={Send} size={40} variant="primary" accessibilityLabel={t("ai.composer.send")} disabled={notConfigured || (!input.trim() && !image)} onPress={() => void send()} />
          )}
        </View>
      </View>
      <HistorySheet sheetRef={historySheet} onOpen={(id) => { setConversationId(id); setMessages([]); historySheet.current?.dismiss(); toast.show({ message: t("mobile.ai.continuing") }); }} />
    </KeyboardAvoidingView>
  );
}

function HistorySheet({ sheetRef, onOpen }: { sheetRef: React.RefObject<SheetRef | null>; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [state, setState] = useState<{ items: ConversationSummary[]; error: unknown; loading: boolean }>({ items: [], error: null, loading: false });
  const load = async (q: string) => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const r = await conversations.list(q);
      setState({ items: Array.isArray(r) ? r : r.conversations ?? [], error: null, loading: false });
    } catch (error) {
      setState({ items: [], error, loading: false });
    }
  };
  return (
    <Sheet ref={sheetRef} snapPoints={["70%"]} onDismiss={() => setSearch("")}>
      <View style={{ gap: 10 }} onLayout={() => void load(search)}>
        <Text variant="title3">{t("mobile.ai.history")}</Text>
        <TextInput value={search} onChangeText={(v) => { setSearch(v); void load(v); }} placeholder={t("common.actions.search")} placeholderTextColor={colors.textSubtle} style={[typeScale.body, { color: colors.text, padding: 10, borderRadius: radii.md, backgroundColor: colors.backgroundMuted }]} />
        {state.error ? <Text variant="footnote" tone="muted">{t(errorKey(state.error))}</Text> : null}
        {!state.error && !state.loading && state.items.length === 0 ? <Text variant="footnote" tone="muted">{t("mobile.ai.noHistory")}</Text> : null}
        {state.items.map((c) => (
          <View key={c.id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Pressable accessibilityRole="button" style={{ flex: 1, paddingVertical: 8 }} onPress={() => onOpen(c.id)}>
              <Text variant="callout" numberOfLines={1}>{c.title ?? t("ai.composer.newChat")}</Text>
            </Pressable>
            <IconButton
              icon={Trash}
              size={32}
              accessibilityLabel={t("common.actions.delete")}
              onPress={() =>
                void conversations.remove(c.id).then(
                  () => load(search),
                  () => toast.show({ message: t("mobile.ai.deleteFailed"), tone: "error" }),
                )
              }
            />
          </View>
        ))}
      </View>
    </Sheet>
  );
}
