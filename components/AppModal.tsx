// The app's only <Modal>, which the `one-modal` and `modal-keeps-landscape` guards in eslint.guards.cjs pin.
//
// React Native's Modal defaults to `supportedOrientations={["portrait"]}` on
// iOS, so one opened in landscape rotates the whole app and leaves the screen
// underneath laid out for the old size — every tap then lands on nothing.
import React from "react";
import { Modal } from "react-native";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { OrientationProvider } from "@/lib/device/orientation";

export function AppModal({
  visible = true,
  animation = "fade",
  onRequestClose,
  onDismiss,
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
  /** Gone from the screen, its closing animation included. */
  onDismiss?: () => void;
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
      onDismiss={onDismiss}
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape"]}
      accessibilityLabel={accessibilityLabel}
    >
      <OrientationProvider testID="modal-orientation-root">{children}</OrientationProvider>
    </Modal>
  );
}
