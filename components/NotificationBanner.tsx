import React, { useEffect, useState } from "react";
import { Text, StyleSheet, Pressable, View } from "react-native";
import { IconButton } from "@/components/IconButton";
import { Mark } from "@/components/parts/Note";
import { Slab } from "@/components/parts/Slab";
import { useBannerPlace, useTakesNamePlace, type BannerOver } from "@/components/bannerPlace";
import { zoomed } from "@/lib/device/orientation";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  ReduceMotion,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Enamel, Font, FontSize, IconSize, Layer, Opacity, Spacing, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { noticeDuration, type NotificationType, type NotificationData } from "@/context/NotificationContext";
import Ionicons from "@expo/vector-icons/Ionicons";
import { notificationGlyph } from "@/components/notificationGlyph";
import { A11yStatus, a11yHidden, a11yVeiled, useA11yHint } from "@/lib/a11y";

export type { NotificationType, NotificationData };

interface Props {
  notification: NotificationData | null;
  onDismiss: () => void;
  over: BannerOver;
}

const MARK: Partial<Record<NotificationType, "done" | "failed">> = {
  done: "done",
  friend_accepted: "done",
  connection: "done",
  game_error: "failed",
};

// Pinned by an app invariant (see CLAUDE.md / ExchangeAnnouncement neighbours):
// slide-in 320ms → wait ~4s → slide-out, always as a single callback chain,
// never as parallel withTiming calls (a second assignment would clobber the
// slide-in before it finishes). Not a lib/theme.ts Motion value because no
// entry there matches 320ms and this exact number is the contract, not a
// generic transition duration.
export const SLIDE_DURATION = 320;

/**
 * Slack on the floor that ends a banner whose animation chain never reported
 * back. Under reduced motion every slide collapses to 0ms but the hold does
 * not, so without it the floor would land on the visible duration exactly —
 * and it must never be the thing that dismisses a banner that is behaving.
 */
const FLOOR_GRACE_MS = 1000;
/** How far over its place it waits, unseen, past the height it hangs at: off the window whatever stands above it. */
const AWAY = 160;
/** Long enough that the longest notice (sq's away-summary body, on the smallest phone) wraps whole. */
const LINES_MAX = 6;
/** And of the short one a narrow place shows: the end of a long name is cut, not dropped to a third line over the page. */
const BRIEF_LINES = 2;
const SLAB_EDGE = 1;
/** In less room than this the words have all of it, and run on in one piece. */
const NARROW = 230;
const WIDEST = 520;
const LINE_H = 19;
/** Where the words have a narrow place to themselves, three lines of them end above what stands under the name. */
const NARROW_LINE_H = 17;
const SLAB_H = 48;

export default function NotificationBanner({ notification, onDismiss, over }: Props) {
  const { t } = useTranslation();
  // Pressing the body runs the notification's own action before it dismisses,
  // and every caller that supplies one navigates away.
  const dismissHint = useA11yHint(
    t(notification?.onPress ? "notificationBanner.openA11yHint" : "notificationBanner.dismissA11yHint")
  );
  const [pressed, setPressed] = useState(false);
  const { box, zoom, beside } = useBannerPlace(over);
  const { top } = box;
  const narrow = box.width / zoom < NARROW;
  // A press on what waits or leads somewhere is no way to put it away.
  const crossed = notification?.sticky === true || notification?.onPress !== undefined;
  useTakesNamePlace(over === "name" && !beside && notification !== null);
  const away = useSharedValue(1);
  const opacity = useSharedValue(0);
  const reduceMotion = usePrefersReducedMotion();

  // Reduced motion: keep the exact same callback chain (still a single,
  // sequential path to onDismiss) but collapse every leg to ~0ms so nothing
  // visibly slides.
  const slideDur = reduceMotion ? 0 : SLIDE_DURATION;

  // Must precede the effect that reads them — the React Compiler skips any component that mutates a value an effect captured.
  function close() {
    away.value = withTiming(1, { duration: slideDur });
    opacity.value = withTiming(0, { duration: slideDur * 0.75 }, (finished) => {
      if (finished) scheduleOnRN(onDismiss);
    });
  }

  function handlePress() {
    close();
    notification?.onPress?.();
  }

  useEffect(() => {
    if (notification) {
      const visibleDuration = noticeDuration(notification);
      const sticky = notification.sticky === true;
      // The hold is reading time, not motion: under the system's reduced motion
      // Reanimated skips a delay not marked `Never`, and the banner flashes.
      away.value = withTiming(0, { duration: slideDur }, (finished) => {
        if (!finished || sticky) return;
        away.value = withDelay(
          visibleDuration,
          withTiming(1, { duration: slideDur }, (finished) => {
            if (finished) scheduleOnRN(onDismiss);
          }),
          ReduceMotion.Never
        );
      });
      opacity.value = withTiming(1, { duration: slideDur }, (finished) => {
        if (!finished || sticky) return;
        opacity.value = withDelay(
          visibleDuration + slideDur * 0.5,
          withTiming(0, { duration: slideDur }),
          ReduceMotion.Never
        );
      });
      // The floor under that chain. Every leg hands on through a `finished`
      // callback, and `finished` is false for any interruption — so a chain
      // broken anywhere leaves the banner standing over the table for the rest
      // of the session. Late enough that it never cuts a healthy one short.
      if (sticky) return;
      const floor = setTimeout(onDismiss, visibleDuration + slideDur * 4 + FLOOR_GRACE_MS);
      return () => clearTimeout(floor);
    } else {
      // Instantly reset when dismissed programmatically
      away.value = withTiming(1, { duration: slideDur });
      opacity.value = withTiming(0, { duration: slideDur });
    }
  }, [notification, opacity, slideDur, onDismiss, away]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -away.value * (AWAY + top) }],
    opacity: opacity.value,
  }));

  const a11yLabel = notification
    ? `${notification.title}. ${notification.message}`
    : undefined;

  return (
    <Animated.View
      testID="notification-banner"
      pointerEvents={notification ? "box-none" : "none"}
      style={[styles.container, box, animStyle]}
      // The banner never unmounts, so with nothing to announce its close button
      // is an invisible control a screen reader still finds. `pointerEvents`
      // answers for the pointer alone.
      {...a11yVeiled(!notification)}
    >
      <Slab style={[styles.banner, over === "table" && styles.overTable, beside && styles.beside, crossed && styles.crossed, narrow && styles.narrow, pressed && styles.bannerPressed, zoomed(zoom)]}>
        {/* The body's copy is a button's face and is hidden as one, so the
            region would have nothing left to announce. */}
        <A11yStatus label={a11yLabel ?? ""} veiled={!notification} role="alert" />
        <Pressable
          onPress={handlePress}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.body, narrow && styles.low]}
          accessibilityRole="button"
          accessibilityLabel={a11yLabel}
          {...dismissHint.props}
        >
          {dismissHint.node}
          {!narrow && (
            <Mark of={MARK[notification?.type ?? "game_info"] ?? "news"}>
              <Ionicons name={notificationGlyph(notification?.type)} size={IconSize.s} color={Enamel.slab.ink} {...a11yHidden()} />
            </Mark>
          )}
          {narrow ? (
            <Text style={[styles.words, styles.close]} numberOfLines={notification?.brief && notification.brief !== notification.message ? BRIEF_LINES : LINES_MAX} {...a11yHidden()} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
              {!notification?.brief && <Text style={styles.title}>{notification?.title ?? ""}</Text>}
              {!notification?.brief && "  "}
              <Text>{notification?.brief ?? notification?.message ?? ""}</Text>
            </Text>
          ) : (
            <View style={styles.said} {...a11yHidden()}>
              <Text style={[styles.words, styles.title]}>{notification?.title ?? ""}</Text>
              <Text style={styles.words} numberOfLines={LINES_MAX} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{notification?.message ?? ""}</Text>
            </View>
          )}
        </Pressable>
        {crossed && (
          <IconButton
            name="close-outline"
            label={t("notificationBanner.closeA11yLabel")}
            onPress={close}
            size="m"
            color={Enamel.slab.ink}
            style={[styles.closeBtn, narrow && styles.near]}
          />
        )}
      </Slab>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    zIndex: Layer.banner,
    justifyContent: "center",
  },
  /** As wide as what it says. */
  banner: {
    maxWidth: "100%",
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.cosy,
    gap: Spacing.xs,
  },
  overTable: { alignSelf: "center" },
  beside: { alignSelf: "flex-end" },
  crossed: { paddingRight: 0 },
  /** The cross's own air is enough of a gap. */
  narrow: { gap: 0, paddingLeft: Spacing.sm },
  /** A whole target, its slab's own edge with it. */
  low: { minHeight: TOUCH_TARGET_MIN, marginVertical: -SLAB_EDGE, paddingVertical: Spacing.xxs },
  body: {
    flexShrink: 1,
    maxWidth: WIDEST,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: SLAB_H,
    paddingVertical: Spacing.xs,
  },
  bannerPressed: { opacity: Opacity.pressed },
  said: { flexShrink: 1 },
  words: { flexShrink: 1, fontFamily: Font.text, fontSize: FontSize.sm, lineHeight: LINE_H, color: Enamel.slab.ink },
  title: { fontFamily: Font.name },
  close: { lineHeight: NARROW_LINE_H },
  /** Its mark stands in the middle of a target wider than it, which may lie over the end of the words. */
  near: { marginLeft: -Spacing.xs },
  closeBtn: { alignItems: "center", justifyContent: "center" },
});
