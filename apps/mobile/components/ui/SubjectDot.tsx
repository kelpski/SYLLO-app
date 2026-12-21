import { View } from "react-native";

import { useTheme } from "@/lib/theme/ThemeProvider";

/** Subject colour marker. Decorative — always pair with the subject name in text. */
export function SubjectDot({ color, size = 10 }: { color?: string | null; size?: number }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? colors.textSubtle }}
    />
  );
}
