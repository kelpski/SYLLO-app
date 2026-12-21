import { CircleExclamationPoint, RefreshCw } from "lucide-react-native";
import { View } from "react-native";

import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme/ThemeProvider";

import { Button } from "./Button";
import { Text } from "./Text";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  secondaryAction?: { label: string; onPress: () => void };
}

export function ErrorState({ title, message, onRetry, retrying, secondaryAction }: ErrorStateProps) {
  const t = useT();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="alert" style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 24, gap: 12 }}>
      <CircleExclamationPoint size={36} color={colors.danger} strokeWidth={1.75} />
      <Text variant="title3" align="center">
        {title ?? t("common.somethingWrong")}
      </Text>
      {message ? (
        <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 320 }}>
          {message}
        </Text>
      ) : null}
      {onRetry ? <Button title={t("common.retry")} icon={RefreshCw} variant="secondary" loading={retrying} onPress={onRetry} /> : null}
      {secondaryAction ? <Button title={secondaryAction.label} variant="ghost" onPress={secondaryAction.onPress} /> : null}
    </View>
  );
}
