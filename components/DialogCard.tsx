import React, { useEffect, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { Easing, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { SlabKey } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, IconSize, Motion, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

const CARD_MAX_W = 420;
const CLOSE = 36;
/** It lands from a little smaller and lower, solid after this part of the way. */
const LANDING = { lower: 14, smaller: 0.06, solid: 0.2 };

/** Where a dialog stands, on the ground AppModal darkens under it. */
export const dialogBackdrop: ViewStyle = {
  flex: 1,
  justifyContent: "center",
  alignItems: "center",
  padding: Spacing.lg,
};

/** Every dialog's one row above its body: the title, and the way out in the corner where nothing has to be answered. */
export function DialogTitle({ title, lines, close, lead, style }: { title: string; lines?: number; lead?: ReactNode; close?: { label: string; onPress: () => void }; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.titleRow, close && styles.titleRowClosable, style]}>
      {lead}
      <Text style={styles.title} accessibilityRole="header" numberOfLines={lines}>
        {title}
      </Text>
      {close && (
        <SlabKey label={close.label} onPress={close.onPress} plate={CLOSE}>
          <Ionicons name="close-outline" size={IconSize.m} color={Enamel.slab.ink} {...a11yHidden()} />
        </SlabKey>
      )}
    </View>
  );
}

/**
 * The one card every dialog is: a wide slab of black enamel, landing in its place. A Modal's own host
 * view is not an accessibility element on iOS, so this is what confines VoiceOver to the dialog.
 */
export function DialogCard({ title, titleLines, close, lead, style, children }: {
  title: string;
  titleLines?: number;
  /** Stands before the title: whose dialog it is. */
  lead?: ReactNode;
  close?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  // Not `entering`: on the web a Keyframe fixes the card's place and size for good once it has played, and its body can still change.
  const landed = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) landed.set(withTiming(1, { duration: Motion.duration.shift, easing: Easing.out(Easing.cubic) }));
  }, [landed, reduceMotion]);
  const lands = useAnimatedStyle(() => {
    const left = 1 - landed.get();
    return { opacity: Math.min(1, landed.get() / LANDING.solid), transform: [{ translateY: left * LANDING.lower }, { scale: 1 - left * LANDING.smaller }] };
  });
  return (
    <Animated.View style={[styles.card, style, lands]} accessibilityViewIsModal accessibilityRole="none">
      <DialogTitle title={title} lines={titleLines} close={close} lead={lead} />
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: CARD_MAX_W,
    borderRadius: Radius.lg,
    ...Surface.ground,
    padding: Spacing.lg,
    gap: Spacing.cosy,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  titleRowClosable: { minHeight: TOUCH_TARGET_MIN, marginTop: -Spacing.sm, marginRight: -Spacing.sm },
  title: { ...Type.heading, flex: 1 },
});
