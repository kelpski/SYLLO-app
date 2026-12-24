import "../global.css";

// Per-weight imports so only the four weights we use are bundled (not all 18 files).
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { Stack } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ConfigRequired } from "@/components/ConfigRequired";
import { ToastProvider } from "@/components/ui";
import { AuthProvider, useAuth } from "@/lib/auth/AuthProvider";
import { I18nProvider } from "@/lib/i18n";
import { OfflineProvider } from "@/lib/offline/OfflineProvider";
import { initMonitoring, setMonitoringUser } from "@/lib/monitoring/sentry";
import { ThemeProvider, useTheme } from "@/lib/theme/ThemeProvider";

export { ErrorBoundary } from "expo-router";

void SplashScreen.preventAutoHideAsync();
initMonitoring();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  // If fonts fail we still render with the system font rather than blocking the app.
  const fontsReady = fontsLoaded || !!fontError;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <I18nProvider>
            <AuthProvider>{fontsReady ? <RootNavigator /> : null}</AuthProvider>
          </I18nProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootNavigator() {
  const { status, user, onboarded, recovery, profileStatus } = useAuth();
  const { colors, isDark, reducedMotion } = useTheme();

  const signedIn = status === "signed_in";
  // Keep the splash up until we know where to send the student.
  const ready = status !== "loading" && !(signedIn && profileStatus === "loading" && !onboarded);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  useEffect(() => setMonitoringUser(user?.id ?? null), [user?.id]);

  if (status === "unconfigured") {
    return (
      <>
        <StatusBar style={isDark ? "light" : "dark"} />
        <ConfigRequired />
      </>
    );
  }
  if (!ready) return null;

  return (
    <OfflineProvider userId={user?.id ?? null}>
      <BottomSheetModalProvider>
        <ToastProvider>
          <StatusBar style={isDark ? "light" : "dark"} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              animation: reducedMotion ? "none" : "default",
            }}
          >
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && recovery}>
              <Stack.Screen name="reset-password" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && !recovery && !onboarded}>
              <Stack.Screen name="onboarding" />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && !recovery && onboarded}>
              <Stack.Screen name="(app)" />
            </Stack.Protected>
            {/* Deep-link target for OAuth / email confirmation / password reset. */}
            <Stack.Screen name="auth/callback" options={{ animation: "fade" }} />
          </Stack>
        </ToastProvider>
      </BottomSheetModalProvider>
    </OfflineProvider>
  );
}
