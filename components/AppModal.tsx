// The app's only <Modal>, which the `one-modal` and `modal-keeps-landscape` guards in eslint.guards.cjs pin.
//
// React Native's Modal defaults to `supportedOrientations={["portrait"]}` on
// iOS, so one opened in landscape rotates the whole app and leaves the screen
// underneath laid out for the old size — every tap then lands on nothing.
import React, { useState } from "react";
import { Modal, StyleSheet, View } from "react-native";
import { InPageModal } from "@/components/pageLayer";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { a11yHidden } from "@/lib/a11y";
import { OrientationProvider, WindowZoom } from "@/lib/device/orientation";

export function AppModal({
  visible = true,
  animation = "fade",
  page = false,
  onRequestClose,
  onDismiss,
  onBackdropPress,
  accessibilityLabel,
  children,
}: {
  visible?: boolean;
  /**
   * `"none"` under reduced motion whatever this says. `"slide"` is for a sheet
   * that arrives from an edge; everything else fades.
   */
  animation?: "fade" | "slide" | "none";
  /** Holds a whole page (components/MenuLayout.tsx) rather than a card over one. */
  page?: boolean;
  /**
   * Escape and the Android back gesture. Pass a no-op where there is nothing
   * to close to — omitting it makes a Modal swallow both silently.
   */
  onRequestClose: () => void;
  /** Gone from the screen, its closing animation included. */
  onDismiss?: () => void;
  /**
   * A press outside the dialog's card. Every full-size view between this and the card is
   * `pointerEvents="box-none"`, or it takes the press. Omitted: only the card's own controls close it.
   */
  onBackdropPress?: () => void;
  accessibilityLabel: string;
  children: React.ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  // react-native-web's Modal keeps an element in the page even while closed, so one never opened is not mounted.
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  if (!opened && !visible) return null;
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
      <OrientationProvider testID="modal-orientation-root">
        {/* A responder rather than a Pressable: react-native-web gives a Pressable a tab index, and
            its modal focuses the first element that takes focus, which would be this hidden one. */}
        {onBackdropPress && (
          <View
            testID="modal-backdrop"
            style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true}
            // react-native-web offers the press up to any scroll of the page under it, a layout shift's included.
            onResponderTerminationRequest={() => false}
            onResponderRelease={onBackdropPress}
            {...a11yHidden()}
          />
        )}
        <InPageModal.Provider value={page}>
          <WindowZoom page={page}>{children}</WindowZoom>
        </InPageModal.Provider>
      </OrientationProvider>
    </Modal>
  );
}
