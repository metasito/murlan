import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { IconButton } from "@/components/IconButton";
import { MENU_MAX_W } from "@/components/pageFrame";
import { useBannerPlace, type BannerOver } from "@/components/bannerPlace";
import { zoomed } from "@/lib/device/orientation";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  ReduceMotion,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Colors, IconSize, Spacing, Radius, Type, Enamel, Surface, TOUCH_TARGET_MIN, Layer } from "@/lib/theme";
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

const COLOR_MAP: Record<NotificationType, string> = {
  friend_request: Colors.accentText,
  friend_accepted: Colors.success,
  game_invite: Colors.info,
  game_info: Colors.textSecondary,
  game_error: Colors.danger,
  afk: Colors.accentText,
  connection: Colors.success,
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
/** Long enough that the longest notice (sq's away-summary body, over home's logo on a phone) wraps whole. */
const MESSAGE_LINES_MAX = 6;
/** Narrower than this it is all words. */
const GLYPH_FROM = 300;

export default function NotificationBanner({ notification, onDismiss, over }: Props) {
  const { t } = useTranslation();
  // Pressing the body runs the notification's own action before it dismisses,
  // and every caller that supplies one navigates away.
  const dismissHint = useA11yHint(
    t(notification?.onPress ? "notificationBanner.openA11yHint" : "notificationBanner.dismissA11yHint")
  );
  const [pressed, setPressed] = useState(false);
  const { left, top, width, zoom } = useBannerPlace(over);
  const away = useSharedValue(1);
  const opacity = useSharedValue(0);
  const reduceMotion = usePrefersReducedMotion();

  // Reduced motion: keep the exact same callback chain (still a single,
  // sequential path to onDismiss) but collapse every leg to ~0ms so nothing
  // visibly slides.
  const slideDur = reduceMotion ? 0 : SLIDE_DURATION;

  // Must precede the effect that reads them — the React Compiler skips any component that mutates a value an effect captured.
  function handlePress() {
    away.value = withTiming(1, { duration: slideDur });
    opacity.value = withTiming(0, { duration: slideDur * 0.75 }, (finished) => {
      if (finished) scheduleOnRN(onDismiss);
    });
    if (notification) notification.onPress?.();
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

  // Always render — animation controls visibility, never unmount
  const color = notification ? COLOR_MAP[notification.type] : Colors.accentText;

  const a11yLabel = notification
    ? `${notification.title}. ${notification.message}`
    : undefined;

  return (
    <Animated.View
      testID="notification-banner"
      pointerEvents={notification ? "box-none" : "none"}
      style={[styles.container, { left, top, width }, animStyle]}
      // The banner never unmounts, so with nothing to announce its close button
      // is an invisible control a screen reader still finds. `pointerEvents`
      // answers for the pointer alone.
      {...a11yVeiled(!notification)}
    >
      <View style={[styles.banner, pressed && styles.bannerPressed, zoomed(zoom)]}>
        {/* The body's copy is a button's face and is hidden as one, so the
            region would have nothing left to announce. */}
        <A11yStatus label={a11yLabel ?? ""} veiled={!notification} role="alert" />
        <Pressable
          onPress={handlePress}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={styles.body}
          accessibilityRole="button"
          accessibilityLabel={a11yLabel}
          {...dismissHint.props}
        >
          {dismissHint.node}
          {width / zoom >= GLYPH_FROM && <Ionicons name={notificationGlyph(notification?.type)} size={IconSize.l} color={color} {...a11yHidden()} />}
          <View style={styles.textGroup} {...a11yHidden()}>
            <Text style={styles.title} numberOfLines={2}>{notification?.title ?? ""}</Text>
            <Text style={styles.message} numberOfLines={MESSAGE_LINES_MAX}>{notification?.message ?? ""}</Text>
          </View>
        </Pressable>
        <IconButton
          name="close-outline"
          label={t("notificationBanner.closeA11yLabel")}
          onPress={handlePress}
          size="m"
          color={Colors.textMuted}
          style={styles.closeBtn}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    zIndex: Layer.banner,
  },
  banner: {
    width: "100%",
    maxWidth: MENU_MAX_W,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    ...Surface.key,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.wide,
    gap: Spacing.cosy,
  },
  body: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.cosy,
    minHeight: TOUCH_TARGET_MIN,
  },
  bannerPressed: { backgroundColor: Enamel.track.foot },
  textGroup: {
    flex: 1,
    gap: Spacing.xxs,
  },
  title: {
    ...Type.subheading,
    color: Colors.text,
  },
  message: {
    ...Type.caption,
    lineHeight: 16,
  },
  closeBtn: {
    marginVertical: -Spacing.sm,
    marginRight: -Spacing.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
