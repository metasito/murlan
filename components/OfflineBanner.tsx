import React, { useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import NetInfo from "@react-native-community/netinfo";
import { useBannerPlace, useTakesNamePlace, type BannerOver } from "@/components/bannerPlace";
import { Mark } from "@/components/parts/Note";
import { Slab } from "@/components/parts/Slab";
import { PresenceDot } from "@/components/PresenceDot";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { zoomed } from "@/lib/device/orientation";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Font, FontSize, Layer, Motion, Spacing, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

/** On the narrowest phone at the largest letters. */
const LINES_MAX = 3;
const DOT = 8;

export function useDeviceOffline(): boolean {
  const [isOffline, setIsOffline] = useState(false);
  useEffect(
    () =>
      NetInfo.addEventListener((state) => {
        // Only flag offline when definitively false — null/undefined stays online.
        // This exact check is an app invariant — do not change it to `!state.isConnected`.
        const offline = state.isConnected === false;
        setIsOffline(offline);
      }),
    []
  );
  return isOffline;
}

let claims = 0;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());
const watch = (w: () => void) => {
  watchers.add(w);
  return () => {
    watchers.delete(w);
  };
};
const claimed = () => claims > 0;

/**
 * A screen that says the connection in its own layout — a table whose turn pill can be seen (Q8),
 * home while it is in front — so the floating pill yields to it.
 */
export function useConnectionClaim(claim: boolean) {
  useEffect(() => {
    if (!claim) return;
    claims += 1;
    tell();
    return () => {
      claims -= 1;
      tell();
    };
  }, [claim]);
}

/** Whether the floating slab stands on the screen in front: the device is offline, and nothing there says so itself. */
export function useOfflineBanner(): boolean {
  const offline = useDeviceOffline();
  const said = useSyncExternalStore(watch, claimed, claimed);
  return offline && !said;
}

/** The same said inside a screen's own title row, whose far end is taken: under the title, where it covers no key. */
export function OfflineLine() {
  const { t } = useTranslation();
  return (
    <View testID="offline-line" accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.line}>
      <PresenceDot size={DOT} online={false} style={styles.dot} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={styles.words}>{t("offlineBanner.text")}</Text>
    </View>
  );
}

/** The slab every notice is, for as long as it holds. */
export function OfflineBanner({ over }: { over: BannerOver }) {
  const { t } = useTranslation();
  const offline = useDeviceOffline();
  const underTable = useSyncExternalStore(watch, claimed, claimed);
  const { box, zoom, beside } = useBannerPlace(over);
  const reduceMotion = usePrefersReducedMotion();
  const shown = offline && !underTable;
  useTakesNamePlace(over === "name" && shown && !beside);
  const seen = useOwnedValue(shown ? 1 : 0);
  useEffect(() => {
    seen.set(withTiming(shown ? 1 : 0, { duration: reduceMotion ? 0 : Motion.duration.shift }));
  }, [reduceMotion, seen, shown]);
  const drops = useAnimatedStyle(() => ({ opacity: seen.get(), transform: [{ translateY: (seen.get() - 1) * TOUCH_TARGET_MIN }] }));
  return (
    <Animated.View
      testID="offline-banner"
      pointerEvents="none"
      style={[styles.band, box, drops]}
      accessibilityRole="alert"
      accessibilityLiveRegion={shown ? "assertive" : "none"}
      {...a11yHidden(!shown)}
    >
      <Slab testID="notice-offline" style={[styles.slab, zoomed(zoom)]}>
        <Mark of="failed" />
        <Text testID="offline-banner-text" numberOfLines={LINES_MAX} style={styles.words} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
          {t("offlineBanner.text")}
        </Text>
      </Slab>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", zIndex: Layer.alert, justifyContent: "center", alignItems: "center" },
  slab: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: Spacing.sm, minHeight: TOUCH_TARGET_MIN, paddingHorizontal: Spacing.cosy },
  line: { flexDirection: "row", alignItems: "center", gap: Spacing.slim },
  dot: { backgroundColor: Enamel.red.face },
  words: { flexShrink: 1, fontFamily: Font.name, fontSize: FontSize.sm, color: Enamel.slab.ink },
});
