/**
 * Toasts with an optional action (Undo). One toast at a time; a new one replaces the old.
 * Positioned above the floating tab bar; announced to screen readers.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { haptics } from "@/lib/haptics";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

import { Text } from "./Text";

export interface ToastOptions {
  message: string;
  tone?: "default" | "success" | "error";
  action?: { label: string; onPress: () => void };
  durationMs?: number;
}

interface ToastState extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  show: (t: ToastOptions) => void;
  hide: () => void;
  /** Extra bottom offset (e.g. tab bar height) for screens with floating chrome. */
  setBottomOffset: (px: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [offset, setOffset] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const insets = useSafeAreaInsets();
  const { colors, reducedMotion } = useTheme();

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);

  const show = useCallback(
    (t: ToastOptions) => {
      if (timer.current) clearTimeout(timer.current);
      const next = { ...t, id: ++seq.current };
      setToast(next);
      AccessibilityInfo.announceForAccessibility(t.message);
      // Toasts with an action stay longer so there is time to Undo.
      timer.current = setTimeout(hide, t.durationMs ?? (t.action ? 6000 : 3500));
    },
    [hide],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ show, hide, setBottomOffset: setOffset }), [show, hide]);
  const accent = toast?.tone === "error" ? colors.danger : toast?.tone === "success" ? colors.success : colors.primary;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          key={toast.id}
          entering={reducedMotion ? undefined : FadeInDown.duration(220)}
          exiting={reducedMotion ? undefined : FadeOutDown.duration(160)}
          pointerEvents="box-none"
          style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 16 + offset }}
        >
          <View
            accessibilityRole="alert"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 12,
              paddingLeft: 16,
              paddingRight: toast.action ? 8 : 16,
              borderRadius: radii.md,
              backgroundColor: colors.elevated,
              borderWidth: 1,
              borderColor: colors.border,
              shadowColor: "#000",
              shadowOpacity: 0.25,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 8 },
              elevation: 8,
            }}
          >
            <View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: accent }} />
            <Text variant="callout" style={{ flex: 1 }}>
              {toast.message}
            </Text>
            {toast.action ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  haptics.tap();
                  toast.action?.onPress();
                  hide();
                }}
                style={({ pressed }) => ({ paddingHorizontal: 12, paddingVertical: 8, borderRadius: radii.sm, opacity: pressed ? 0.6 : 1 })}
              >
                <Text variant="bodyStrong" tone="primary">
                  {toast.action.label}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>.");
  return ctx;
}
