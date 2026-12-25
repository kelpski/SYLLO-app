/**
 * Smart Import: screenshot/photo (camera or library), PDF (document picker) or pasted text →
 * server extraction → editable review. Shared content from other apps (share sheet) lands here.
 */
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Camera, ClipboardPaste, FileText, ImagePlus, Info } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, TextInput, View } from "react-native";

import { ApiStateNotice } from "@/components/common/ApiStateNotice";
import { ChipRow } from "@/components/common/Chips";
import { Screen } from "@/components/layout/Screen";
import { Button, Card, PressableCard, Text } from "@/components/ui";
import { usePreferences } from "@/lib/data/hooks";
import { importText, uploadImport, type ImportFile, type ImportKind } from "@/lib/import/api";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

export default function ImportScreen() {
  const params = useLocalSearchParams<{ text?: string; fileUri?: string; fileName?: string; mimeType?: string }>();
  const t = useT();
  const { colors } = useTheme();
  const prefs = usePreferences();
  const [text, setText] = useState(params.text ?? "");
  const [what, setWhat] = useState<"homework" | "timetable">("homework");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const retain = prefs.data?.retain_import_uploads ?? false;

  const run = async (fn: () => Promise<{ batch: { id: string } }>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      router.replace({ pathname: "/import/[id]", params: { id: r.batch.id } });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const files = (list: ImportFile[], kind: ImportKind) => run(() => uploadImport(what === "timetable" ? "timetable" : kind, list, retain));

  // Content shared into Werloo from another app.
  useEffect(() => {
    // One-shot reaction to content shared into Werloo (navigation param), not derived state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.fileUri) void files([{ uri: params.fileUri, name: params.fileName ?? "shared", mimeType: params.mimeType ?? "application/octet-stream" }], "share");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.fileUri]);

  const pickImage = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t("mobile.permissions.title"), t(camera ? "mobile.permissions.camera" : "mobile.permissions.photos"));
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsMultipleSelection: !camera, selectionLimit: 5 };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled) return;
    await files(
      res.assets.map((a, i) => ({ uri: a.uri, name: a.fileName ?? `image-${i + 1}.jpg`, mimeType: a.mimeType ?? "image/jpeg" })),
      camera ? "photo" : "screenshot",
    );
  };

  const pickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true, multiple: false });
    if (res.canceled) return;
    const a = res.assets[0]!;
    await files([{ uri: a.uri, name: a.name, mimeType: a.mimeType ?? "application/pdf" }], "pdf");
  };

  return (
    <Screen edgeTop={false}>
      <Stack.Screen options={{ title: t("nav.import") }} />
      <Card style={{ flexDirection: "row", gap: 10, backgroundColor: colors.backgroundMuted }}>
        <Info size={18} color={colors.textMuted} />
        <Text variant="footnote" tone="muted" style={{ flex: 1 }}>{t("import.eklaseUnavailable")}</Text>
      </Card>
      <ChipRow value={what} onChange={setWhat} options={[{ value: "homework", label: t("mobile.import.homework") }, { value: "timetable", label: t("mobile.import.timetable") }]} />
      {error ? <ApiStateNotice error={error} /> : null}
      <View style={{ gap: 10 }}>
        <PressableCard onPress={() => void pickImage(false)} disabled={busy} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <ImagePlus size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{t("onboarding.steps.timetable.fromScreenshot")}</Text>
            <Text variant="footnote" tone="muted">{t("onboarding.steps.timetable.fromScreenshotHint")}</Text>
          </View>
        </PressableCard>
        <PressableCard onPress={() => void pickImage(true)} disabled={busy} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <Camera size={22} color={colors.primary} />
          <Text variant="bodyStrong" style={{ flex: 1 }}>{t("mobile.import.photo")}</Text>
        </PressableCard>
        <PressableCard onPress={() => void pickPdf()} disabled={busy} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <FileText size={22} color={colors.primary} />
          <Text variant="bodyStrong" style={{ flex: 1 }}>{t("mobile.import.pdf")}</Text>
        </PressableCard>
      </View>
      <Card style={{ gap: 10 }}>
        <Text variant="bodyStrong">{t("onboarding.steps.timetable.fromText")}</Text>
        <Text variant="footnote" tone="muted">{t("onboarding.steps.timetable.fromTextHint")}</Text>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder={t("mobile.import.pastePlaceholder")}
          placeholderTextColor={colors.textSubtle}
          accessibilityLabel={t("onboarding.steps.timetable.fromText")}
          style={[typeScale.body, { minHeight: 120, color: colors.text, padding: 12, borderRadius: radii.md, backgroundColor: colors.backgroundMuted, textAlignVertical: "top" }]}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title={t("mobile.import.paste")} icon={ClipboardPaste} variant="secondary" size="sm" onPress={() => void Clipboard.getStringAsync().then((s) => s && setText(s))} />
          <Button title={t("common.actions.import")} size="sm" loading={busy} disabled={!text.trim()} onPress={() => void run(() => importText(text.trim(), what === "timetable" ? "timetable" : "text"))} />
        </View>
      </Card>
      <Text variant="caption" tone="subtle">{t(retain ? "mobile.import.retainOn" : "mobile.import.retainOff")}</Text>
    </Screen>
  );
}
