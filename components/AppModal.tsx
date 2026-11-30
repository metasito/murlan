// The app's only <Modal>, which the `one-modal` and `modal-keeps-landscape` guards in eslint.guards.cjs pin.
//
// React Native's Modal defaults to `supportedOrientations={["portrait"]}` on
// iOS, so one opened in landscape rotates the whole app and leaves the screen
// underneath laid out for the old size — every tap then lands on nothing.
import React from "react";
import { Modal, StyleSheet } from "react-native";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { OrientationProvider } from "@/lib/device/orientation";
import { Colors, FontSize, Radius, Shadow, Spacing, Type } from "@/lib/theme";

const CARD_MAX_W = 360;

/** The one look every dialog drawn inside an AppModal shares: its dimmed backdrop, its card, its title. */
export const modalSurface = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.lg,
  },
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    padding: Spacing.lg,
    gap: Spacing.cosy,
    ...Shadow.overlay,
  },
  title: { ...Type.heading, fontSize: FontSize.xl, letterSpacing: 0.5 },
});

export function AppModal({
  visible = true,
  animation = "fade",
  onRequestClose,
  accessibilityLabel,
  children,
}: {
  visible?: boolean;
  /**
   * `"none"` under reduced motion whatever this says. `"slide"` is for a sheet
   * that arrives from an edge; everything else fades.
   */
  animation?: "fade" | "slide" | "none";
  /**
   * Escape and the Android back gesture. Pass a no-op where there is nothing
   * to close to — omitting it makes a Modal swallow both silently.
   */
  onRequestClose: () => void;
  accessibilityLabel?: string;
  children: React.ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? "none" : animation}
      onRequestClose={onRequestClose}
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape"]}
      accessibilityLabel={accessibilityLabel}
    >
      <OrientationProvider testID="modal-orientation-root">{children}</OrientationProvider>
    </Modal>
  );
}
