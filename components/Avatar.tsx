// A player, as a circle: the initial of their name, or the glyph for a seat
// nobody is in yet. One scale for the whole app.
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Colors, Font, FontSize, Radius } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import { nameInitial } from "@/lib/game/initials";

export type AvatarSize = "sm" | "md" | "lg" | "xl";

export const DIAMETER: Record<AvatarSize, number> = { sm: 30, md: 36, lg: 42, xl: 52 };
const INITIAL: Record<AvatarSize, number> = {
  sm: FontSize.sm,
  md: FontSize.md,
  lg: FontSize.lg,
  xl: FontSize.xl,
};
/** The empty-seat glyph, kept a little inside the circle at every step. */
const GLYPH_RATIO = 0.44;
const RING = 1;
const DOT_RATIO = 0.26;
const DOT_BORDER = 2;
const BADGE_RATIO = 0.42;
const BADGE_GLYPH_RATIO = 0.62;
const BADGE_OVERHANG = -2;

export function Avatar({
  name,
  size = "md",
  ring = false,
  /** Undefined draws no dot at all — an avatar with no presence to report. */
  online,
  bot = false,
  style,
}: {
  /** Absent for a seat still waiting: the circle then carries the invite glyph. */
  name?: string;
  size?: AvatarSize;
  /** The hairline that marks the signed-in account's own avatar. */
  ring?: boolean;
  /** A bot has no presence, so its mark takes the corner the online dot would. */
  online?: boolean;
  bot?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const diameter = DIAMETER[size];
  const dot = Math.round(diameter * DOT_RATIO);
  const badge = Math.round(diameter * BADGE_RATIO);
  return (
    <View
      style={[
        styles.circle,
        { width: diameter, height: diameter },
        name === undefined && styles.vacant,
        bot && styles.bot,
        ring && styles.ring,
        style,
      ]}
      {...a11yHidden()}
    >
      {name === undefined ? (
        <Ionicons
          name="person-add-outline"
          size={Math.round(diameter * GLYPH_RATIO)}
          color={Colors.textMuted}
          {...a11yHidden()}
        />
      ) : (
        <Text style={[styles.initial, bot && styles.botInitial, { fontSize: INITIAL[size] }]}>
          {nameInitial(name)}
        </Text>
      )}
      {bot ? (
        <View style={[styles.badge, { width: badge, height: badge }]}>
          <Ionicons name="sparkles-outline" size={Math.round(badge * BADGE_GLYPH_RATIO)} color={Colors.gold} {...a11yHidden()} />
        </View>
      ) : online !== undefined && (
        <View
          style={[
            styles.dot,
            { width: dot, height: dot },
            { backgroundColor: online ? Colors.success : Colors.textMuted },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    borderRadius: Radius.full,
    backgroundColor: Colors.felt,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  vacant: { backgroundColor: Colors.bgCard },
  bot: { backgroundColor: Colors.bgElevated, borderWidth: RING, borderColor: Colors.goldSoft },
  ring: { borderWidth: RING, borderColor: Colors.gold },
  initial: { fontFamily: Font.rajdhaniBold, color: Colors.gold },
  botInitial: { color: Colors.text },
  badge: {
    position: "absolute",
    bottom: BADGE_OVERHANG,
    right: BADGE_OVERHANG,
    borderRadius: Radius.full,
    backgroundColor: Colors.bgCard,
    borderWidth: RING,
    borderColor: Colors.goldBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    borderRadius: Radius.full,
    borderWidth: DOT_BORDER,
    borderColor: Colors.bgSurface,
  },
});
