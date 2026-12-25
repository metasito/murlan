// The app's only <Modal>, which the `one-modal` and `modal-keeps-landscape` guards in eslint.guards.cjs pin.
//
// React Native's Modal defaults to `supportedOrientations={["portrait"]}` on
// iOS, so one opened in landscape rotates the whole app and leaves the screen
// underneath laid out for the old size — every tap then lands on nothing.
import React, { useEffect, useState } from "react";
import { Modal, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { InPageModal } from "@/components/pageLayer";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { a11yHidden } from "@/lib/a11y";
import { OrientationProvider, WindowZoom } from "@/lib/device/orientation";
import { byTestId, focusFirstIn } from "@/lib/focus";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Motion } from "@/lib/theme";

const ROOT = "modal-orientation-root";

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
  // A Modal's own fade takes 300 ms on the web and has no length to set: what it holds comes and goes here instead.
  const fades = animation === "fade" && !reduceMotion;
  // react-native-web's Modal keeps an element in the page even while closed, so one never opened is not mounted.
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  const [leaving, setLeaving] = useState(false);
  const [was, setWas] = useState(visible);
  if (was !== visible) {
    setWas(visible);
    setLeaving(fades && !visible);
  }
  const seen = useOwnedValue(0);
  useEffect(() => {
    if (visible) seen.set(fades ? withTiming(1, { duration: Motion.duration.tap }) : 1);
    else
      seen.set(
        withTiming(0, { duration: fades ? Motion.duration.notice : 0 }, (finished) => {
          "worklet";
          if (finished) scheduleOnRN(setLeaving, false);
        })
      );
  }, [fades, seen, visible]);
  const dark = useAnimatedStyle(() => ({ opacity: seen.get() }));
  // Solid all the way in, and gone while the ground is still dark: its words never stand over those under it.
  const held = useAnimatedStyle(() => ({ opacity: leaving ? Math.max(0, 2 * seen.get() - 1) : 1 }));
  if (!opened && !visible) return null;
  return (
    <Modal
      visible={visible || leaving}
      transparent
      animationType={reduceMotion || fades ? "none" : animation}
      onRequestClose={onRequestClose}
      onDismiss={onDismiss}
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape"]}
      accessibilityLabel={accessibilityLabel}
    >
      <OrientationProvider testID={ROOT}>
        <TakesFocus open={visible} />
        {!page && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ground, fades && dark]} {...a11yHidden()} />}
        <Animated.View pointerEvents={leaving ? "none" : "box-none"} style={[styles.fill, fades && held]} {...a11yHidden(leaving)}>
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
          <WindowZoom page>{children}</WindowZoom>
        </InPageModal.Provider>
        </Animated.View>
      </OrientationProvider>
    </Modal>
  );
}

/** Inside what the modal holds, which stands in the page only after the modal itself does. */
function TakesFocus({ open }: { open: boolean }) {
  useEffect(() => (open ? focusFirstIn(byTestId(ROOT)) : undefined), [open]);
  return null;
}

const styles = StyleSheet.create({ fill: { flex: 1 }, ground: { backgroundColor: Colors.overlay } });
