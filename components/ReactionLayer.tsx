// Emoji reactions for the online table.
//
// Split into three pieces because they render in three different places: the
// trigger is the control rail's lower knob, the tray opens beside it, and the
// emojis themselves rise from the felt. The <GameTable> slots (`railExtra`,
// `overlays`) keep each one where it belongs.

import React, { useEffect } from "react";
import { Text, StyleSheet, Pressable, type DimensionValue } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  withSequence,
  withSpring,
  Easing,
  ReduceMotion,
  SlideInLeft,
} from "react-native-reanimated";
import { Colors, Font, FontSize, Layer, Motion, motionMs, Radius, Scrim, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTableReactions, type TableReaction } from "@/lib/reactions";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { a11yHidden } from "@/lib/a11y";
import { RailKnob } from "@/components/table/chrome";

// The spoken word travels with the glyph: a label built from the glyph alone leaves
// the announcement to the OS's emoji pronunciation.
const EMOJIS = [
  { glyph: "😂", labelKey: "reactionLayer.emoji.laugh" },
  { glyph: "🔥", labelKey: "reactionLayer.emoji.fire" },
  { glyph: "😤", labelKey: "reactionLayer.emoji.frustrated" },
  { glyph: "👏", labelKey: "reactionLayer.emoji.applause" },
  { glyph: "😱", labelKey: "reactionLayer.emoji.shock" },
  { glyph: "🤡", labelKey: "reactionLayer.emoji.clown" },
  { glyph: "💣", labelKey: "reactionLayer.emoji.bomb" },
  { glyph: "👑", labelKey: "reactionLayer.emoji.crown" },
] as const satisfies readonly { glyph: string; labelKey: TranslationKey }[];

/** Above the picker it flies out of; the gap itself carries no meaning. */
const EMOJI_Z = Layer.held + 1;

/** How long a reaction stays on screen as it rises. */
const RISE_MS = 1800;
const RISE_PX = -80;
/** The glyph's share of the knob, as the menu knob beside it draws its own. */
const TRIGGER_GLYPH = 0.45;
const PANEL_RADIUS = Radius.md + 4;

/** Just inside the sender's own edge of the felt, as this viewer sees the table. */
export const REACTION_ANCHOR: Record<FlyDirection, { left: DimensionValue; top: DimensionValue }> = {
  bottom: { left: "50%", top: "60%" },
  top:    { left: "50%", top: "20%" },
  left:   { left: "15%", top: "45%" },
  right:  { left: "80%", top: "45%" },
};

function FloatingReaction({ reaction, direction }: { reaction: TableReaction; direction: FlyDirection }) {
  const reduceMotion = usePrefersReducedMotion();
  const y = useSharedValue(reduceMotion ? 0 : Spacing.md);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const appear = motionMs("shift", reduceMotion);
    opacity.value = withSequence(
      ReduceMotion.Never,
      withTiming(1, { duration: appear }),
      withTiming(0, { duration: RISE_MS - appear })
    );
    if (reduceMotion) return;
    y.value = withSequence(
      ReduceMotion.Never,
      withSpring(0, Motion.spring.land),
      withTiming(RISE_PX, { duration: RISE_MS - appear, easing: Easing.out(Easing.quad) })
    );
  }, [opacity, reduceMotion, y]);

  const aStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      testID={`reaction-from-${reaction.fromSeat}`}
      style={[styles.floatingEmoji, REACTION_ANCHOR[direction], aStyle]}
    >
      <Text style={styles.floatingEmojiText}>{reaction.emoji}</Text>
      <Text style={styles.floatingEmojiName}>{reaction.username}</Text>
    </Animated.View>
  );
}

/** Reads the reaction store itself, so a reaction re-renders this and nothing else. */
export function FloatingReactions({ viewerSeat, playerCount }: { viewerSeat: number; playerCount: number }) {
  const reactions = useTableReactions();
  return (
    <>
      {reactions.map((r) => (
        <FloatingReaction key={r.id} reaction={r} direction={seatDirection(r.fromSeat, viewerSeat, playerCount)} />
      ))}
    </>
  );
}

export function ReactionTrigger({ onPress, size }: { onPress: () => void; size: number }) {
  const { t } = useTranslation();
  return (
    <RailKnob onPress={onPress} a11yLabel={t("reactionLayer.triggerA11yLabel")} size={size}>
      <Ionicons name="chatbubble-ellipses-outline" size={size * TRIGGER_GLYPH} color={Colors.gold} {...a11yHidden()} />
    </RailKnob>
  );
}

export function ReactionPanel({
  onSelect,
  onClose,
  left,
  bottom,
}: {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  /** Beside the rail's lower knob — the trigger this tray belongs to. */
  left: number;
  bottom: number;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Animated.View
      entering={reduceMotion ? undefined : SlideInLeft.duration(Motion.duration.shift)}
      style={[styles.panel, { left, bottom }]}
    >
      {EMOJIS.map(({ glyph, labelKey }) => (
        <Pressable
          key={glyph}
          onPress={() => {
            onSelect(glyph);
            onClose();
          }}
          style={({ pressed }) => [styles.emojiBtn, pressed && styles.emojiBtnPressed]}
          accessibilityRole="button"
          accessibilityLabel={t("reactionLayer.emojiA11yLabel", { emoji: t(labelKey) })}
        >
          <Text style={styles.emojiBtnText} {...a11yHidden()}>{glyph}</Text>
        </Pressable>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: "absolute",
    backgroundColor: Colors.bgSurface,
    borderRadius: PANEL_RADIUS,
    borderWidth: 1,
    borderColor: Colors.border,
    flexDirection: "row",
    flexWrap: "wrap",
    padding: Spacing.sm,
    gap: Spacing.xs,
    width: 208,
    zIndex: Layer.held,
  },
  emojiBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.sm,
  },
  // Colour, not scale: the "glyph" here is text, and scaling it resamples it.
  emojiBtnPressed: { backgroundColor: Colors.goldMuted },
  emojiBtnText: { fontSize: FontSize.xl },

  floatingEmoji: {
    position: "absolute",
    alignItems: "center",
    zIndex: EMOJI_Z,
  },
  floatingEmojiText: { fontSize: FontSize.hero },
  floatingEmojiName: {
    fontFamily: Font.inter,
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    backgroundColor: Scrim.heavy,
    borderRadius: Radius.sm / 2,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xxs,
  },
});
