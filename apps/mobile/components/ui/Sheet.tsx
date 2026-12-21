/**
 * Themed bottom sheet built on @gorhom/bottom-sheet (v5, Reanimated 4 compatible).
 * Usage: `const ref = useRef<SheetRef>(null); ref.current?.present()`.
 * Requires <BottomSheetModalProvider> at the root (see app/_layout.tsx).
 */
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetView,
  type BottomSheetBackdropProps,
  type BottomSheetModal as BottomSheetModalType,
} from "@gorhom/bottom-sheet";
import { forwardRef, useCallback, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/lib/theme/ThemeProvider";
import { radii } from "@/theme/tokens";

export type SheetRef = BottomSheetModalType;

export interface SheetProps {
  children: ReactNode;
  onDismiss?: () => void;
  /** Leave undefined for content-sized sheets. */
  snapPoints?: (string | number)[];
  accessibilityLabel?: string;
}

export const Sheet = forwardRef<SheetRef, SheetProps>(function Sheet({ children, onDismiss, snapPoints, accessibilityLabel }, ref) {
  const { colors, reducedMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const renderBackdrop = useCallback(
    (props: BottomSheetBackdropProps) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} pressBehavior="close" opacity={0.55} />
    ),
    [],
  );
  return (
    <BottomSheetModal
      ref={ref}
      snapPoints={snapPoints}
      enableDynamicSizing={!snapPoints}
      onDismiss={onDismiss}
      backdropComponent={renderBackdrop}
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      android_keyboardInputMode="adjustResize"
      animateOnMount={!reducedMotion}
      accessibilityLabel={accessibilityLabel}
      backgroundStyle={{ backgroundColor: colors.card, borderRadius: radii.xl }}
      handleIndicatorStyle={{ backgroundColor: colors.border, width: 40 }}
    >
      <BottomSheetView style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
        {children}
      </BottomSheetView>
    </BottomSheetModal>
  );
});
