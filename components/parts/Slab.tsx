import React, { type ComponentRef, type ReactNode, type Ref } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { Gradient } from "@/components/parts/Gradient";
import Animated from "react-native-reanimated";
import { IS_KEY } from "@/components/parts/keyInput";
import { useSink } from "@/components/parts/press";
import { SIDE } from "@/components/parts/GoldButton";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import { Enamel, enamelEdge, Font, Opacity, Spacing, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

/** What a slab's own side takes under it: the last one on a page ends this much over the page's foot. */
export const LIP = Spacing.xs;
const CORNER = 12;
const SINK = 2;
const LEADING = 1.2;

const FACE = {
  slab: [Enamel.slab.lit, Enamel.slab.foot],
  gold: [Enamel.gold.face, Enamel.gold.face],
  ivory: [Enamel.ivory.lit, Enamel.ivory.foot],
} as const;

/** A piece of black enamel: a name's plate, a notice, a long list's ground; of ivory what somebody says or has chosen, and of the gold button's enamel the one key a row is about. Its size is the caller's, its look is not. */
export function Slab({ k = 1, corner = CORNER, of = "slab", flat = false, side, style, testID, children }: { k?: number; corner?: number; of?: keyof typeof FACE; /** How deep its own side is. */ side?: number; /** Laid into another piece, on no side of its own. */ flat?: boolean; style?: StyleProp<ViewStyle>; testID?: string; children?: ReactNode }) {
  return (
    <Gradient testID={testID} colors={FACE[of]} style={[{ borderRadius: corner * k }, !flat && enamelEdge(of, k, { side }), style]}>
      {children}
    </Gradient>
  );
}

/** A slab to press. `style` places and sizes it; `children` stand in its middle. */
export function SlabKey({
  k = 1,
  corner,
  label,
  hint,
  role = "button",
  checked,
  onPress,
  feedback = "light",
  disabled = false,
  told = false,
  busy,
  expanded,
  plate,
  face,
  gold,
  ivory,
  paired = false,
  testID,
  ref,
  style,
  children,
}: {
  k?: number;
  corner?: number;
  label: string;
  hint?: string;
  /** A switch says with `checked` whether it is on. */
  role?: "button" | "switch";
  checked?: boolean;
  onPress: () => void;
  feedback?: UiFeedbackKind;
  disabled?: boolean;
  /** What it shows is an answer, not an offer: drawn in full ink while it cannot be pressed. */
  told?: boolean;
  busy?: boolean;
  /** Whether what it opens is open. */
  expanded?: boolean;
  /** The side of the slab that shows, where that is less than the target round it. */
  plate?: number;
  /** How high the slab that shows is, where that is less than the target it stands in the middle of. */
  face?: number;
  gold?: boolean;
  ivory?: boolean;
  /** In a row with a gold key: its side is as deep as that one's and within its size, so that both end on one line. */
  paired?: boolean;
  testID?: string;
  ref?: Ref<ComponentRef<typeof View>>;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { sunk, sink } = useSink(SINK * k);
  const hinted = useA11yHint(hint);
  return (
    <Pressable
      ref={ref}
      testID={testID}
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        // A switch answers after the change, so the vibration's own is felt turning on.
        if (role !== "switch") uiFeedback(feedback);
        onPress();
        if (role === "switch") uiFeedback(feedback);
      }}
      disabled={disabled}
      accessibilityLabel={label}
      {...hinted.props}
      {...a11yState({ role, disabled, busy, expanded, checked })}
      {...IS_KEY}
      style={[styles.key, plate !== undefined && styles.round, face !== undefined && styles.low, style]}
    >
      <Animated.View style={[plate !== undefined ? { width: plate, height: plate } : face !== undefined ? { height: face } : [styles.fill, paired && { paddingBottom: SIDE * k }], sunk]}>
        <Slab k={k} side={paired ? SIDE : undefined} corner={corner} of={gold ? "gold" : ivory ? "ivory" : "slab"} style={styles.middle}>
          <View style={[styles.row, disabled && !told && styles.off]}>{children}</View>
        </Slab>
      </Animated.View>
      {hinted.node}
    </Pressable>
  );
}

/** The words on a slab that is pressed: the key itself says them aloud. */
export function SlabText({ size, lines = 1, color = Enamel.slab.ink, align = "center", children }: { size: number; lines?: number; color?: string; align?: "center" | "left"; children: string }) {
  return (
    <Text {...a11yHidden()} numberOfLines={lines} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE} style={[styles.words, { fontSize: size, lineHeight: size * LEADING, color, textAlign: align }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  key: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  round: { alignItems: "center", justifyContent: "center" },
  low: { justifyContent: "center" },
  fill: { flex: 1 },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  words: { fontFamily: Font.title },
  off: { opacity: Opacity.disabled },
});
