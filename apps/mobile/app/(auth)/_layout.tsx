import { Stack } from "expo-router";

import { useTheme } from "@/lib/theme/ThemeProvider";

export const unstable_settings = { initialRouteName: "sign-in" };

export default function AuthLayout() {
  const { colors, reducedMotion } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: reducedMotion ? "none" : "slide_from_right",
      }}
    />
  );
}
