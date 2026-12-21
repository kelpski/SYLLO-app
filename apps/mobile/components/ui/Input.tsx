import { Eye, EyeOff } from "lucide-react-native";
import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, TextInput, View, type TextInputProps } from "react-native";

import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii, typeScale } from "@/theme/tokens";

import { Text } from "./Text";

export interface InputProps extends TextInputProps {
  label: string;
  error?: string | null;
  hint?: string | null;
  /** Adds a show/hide toggle for passwords. */
  secureToggle?: boolean;
  showLabel?: string;
  hideLabel?: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

export function Input({
  label,
  error,
  hint,
  secureToggle,
  secureTextEntry,
  showLabel = "Show password",
  hideLabel = "Hide password",
  style,
  onFocus,
  onBlur,
  ref,
  ...rest
}: InputProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const secure = secureToggle ? hidden : secureTextEntry;
  const borderColor = error ? colors.danger : focused ? colors.primary : colors.border;

  return (
    <View style={{ gap: 6 }}>
      <Text variant="footnote" tone="muted" nativeID={`${label}-label`}>
        {label}
      </Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: colors.card,
          borderRadius: radii.md,
          borderWidth: focused || error ? 1.5 : 1,
          borderColor,
          minHeight: 50,
          paddingHorizontal: 14,
        }}
      >
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityLabelledBy={`${label}-label`}
          placeholderTextColor={colors.textSubtle}
          selectionColor={colors.primary}
          secureTextEntry={secure}
          maxFontSizeMultiplier={1.6}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[typeScale.body, { flex: 1, color: colors.text, paddingVertical: 12 }, style]}
          {...rest}
        />
        {secureToggle ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? showLabel : hideLabel}
            hitSlop={10}
            onPress={() => setHidden((h) => !h)}
          >
            {hidden ? <Eye size={20} color={colors.textMuted} /> : <EyeOff size={20} color={colors.textMuted} />}
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="footnote" tone="subtle">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
