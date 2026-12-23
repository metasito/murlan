import { useEffect, useState, type ReactNode } from "react";
import { View, StyleSheet, Pressable, type AccessibilityProps, type ViewProps } from "react-native";
import {
  useAnimatedStyle,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import {
  Colors,
  Font,
  FontSize,
  Motion,
  Spacing,
  Layer,
  Tracking,
} from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { RAIL_KNOB_ALIGN, type Rect } from "@/components/tableLayout";
import type { Channel } from "@/lib/harnessChannels";
import { scheduleOnRN } from "react-native-worklets";

/**
 * A sentence for the browser harness, on a channel lib/harnessChannels.ts registers. Not a
 * label: a container that cannot be `accessible` names no reader. The cast is for web-only `dataSet`.
 */
export const harnessState = <S extends Partial<Record<Channel, string>>>(
  state: S & Record<Exclude<keyof S, Channel>, never>,
) => ({ dataSet: state }) as ViewProps;

// ─── Control rail ─────────────────────────────────────────────────────────────

/**
 * The table's control column, always against the left edge: `top` at the
 * head, `bottom` at the foot, and a cutout on that edge in the gap between
 * them. Its width comes from `railWidth` (components/tableFrame.ts),
 * which floors it well above a 44pt knob so a phone with no cutout lays out
 * exactly like one with a Dynamic Island.
 */
/** The rail stays reachable behind a layer that traps focus (lib/a11y.tsx). */
export const RAIL_TESTID = "control-rail";

export function ControlRail({
  width,
  height,
  menu,
  foot,
  top,
  bottom,
  veiled,
}: {
  width: number;
  height: number;
  /** `tableLayout`'s knob slots: `top` hangs from the menu's, `bottom` stands on the foot's. */
  menu: Rect;
  foot: Rect;
  top?: ReactNode;
  bottom?: ReactNode;
  /**
   * The rail answers to a cover that paints over it, and deliberately not to
   * the settings sheet — the sheet is closed by the knob on this rail, so
   * veiling it there would shut the reader inside with no way out.
   */
  veiled?: AccessibilityProps;
}) {
  return (
    <View
      testID={RAIL_TESTID}
      style={[railStyles.rail, { width }]}
      {...veiled}
    >
      <View style={[railStyles.slot, { width, top: menu.y }]}>{top}</View>
      <View style={[railStyles.slot, { width, bottom: height - foot.y - foot.h }]}>{bottom}</View>
    </View>
  );
}

/**
 * One knob on the rail. `size` is `physicalTouchTarget(scale)`
 * (components/cardFaceModel.ts) — a touch target's floor is physical size, so
 * it grows with the table's scale but never shrinks below 44pt.
 */
export function RailKnob({
  onPress,
  a11yLabel,
  size,
  expanded,
  disabled,
  testID,
  children,
}: {
  onPress: () => void;
  a11yLabel: string;
  size: number;
  /** Set on a knob that opens something beside it — the settings sheet. */
  expanded?: boolean;
  disabled?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      accessibilityLabel={a11yLabel}
      {...a11yState({ role: "button", expanded, disabled })}
      style={({ pressed }) => [
        railStyles.knob,
        { width: size, height: size, borderRadius: size / 2 },
        pressed && railStyles.knobPressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

/** Over the felt and the seats, under the banners and the overlays. */
const RAIL_Z = Layer.rail;

const railStyles = StyleSheet.create({
  rail: {
    position: "absolute",
    top: 0,
    left: 0,
    bottom: 0,
    zIndex: RAIL_Z,
    pointerEvents: "box-none",
  },
  slot: { position: "absolute", left: 0, alignItems: RAIL_KNOB_ALIGN },
  knob: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.chipFill,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
  },
  knobPressed: { borderColor: Colors.goldStrong, backgroundColor: Colors.goldMuted },
});

// ─── Portrait overlay ─────────────────────────────────────────────────────────

export const portraitOverlayStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.overlayOpaque,
    alignItems: "center",
    justifyContent: "center",
    zIndex: Layer.held,
  },
  card: {
    alignItems: "center",
    gap: Spacing.md,
    paddingHorizontal: Spacing.xxl,
  },
  title: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.xl,
    color: Colors.text,
    letterSpacing: Tracking.title,
    textAlign: "center",
  },
  sub: {
    fontFamily: Font.inter,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 22,
  },
});

// ─── Shared table styles ──────────────────────────────────────────────────────

export const sharedTableStyles = StyleSheet.create({
  tableOverlay: {
    position: "absolute",
    overflow: "visible",
  },
  tableContent: { flex: 1 },
  topSection: { position: "absolute", alignItems: "center" },
  midSection: { position: "absolute" },
  // A side seat's fan is wider than its slot and is meant to be: it leans in
  // over the felt, the way a real player's hand does. Standing each seat
  // against the table's outer edge is what keeps that overflow pointing
  // inward — centred, half of it lands off the side of the screen and takes
  // the avatar with it.
  sideSection: { position: "absolute", justifyContent: "center" },
  sideSectionLeft: { alignItems: "flex-start" },
  sideSectionRight: { alignItems: "flex-end" },
  // Above both side seats: a combination thrown from a side seat crosses that
  // seat's own column on its way in, and the flight is drawn in here so that it
  // lands on the pile's centre rather than the screen's.
  centerSection: { position: "absolute", alignItems: "center", justifyContent: "center", zIndex: Layer.table },
  handSection: { position: "absolute" },
});

/**
 * The HUD chips and the reactions trigger fade rather than vanish under focus
 * mode — kept mounted throughout, so a timer or an in-flight animation living
 * inside them (the turn countdown included) is never torn down and restarted
 * by a toggle that is about decluttering the felt, not about the turn itself.
 */
export function useFocusFade(focusMode: boolean, onShown?: (shown: true) => void) {
  const fade = useOwnedValue(1);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    const target = focusMode ? 0 : 1;
    if (reduceMotion) {
      cancelAnimation(fade);
      fade.set(target);
      if (target === 1 && onShown) onShown(true);
      return;
    }
    fade.set(
      withTiming(target, { duration: Motion.duration.travel }, (finished) => {
        if (finished && target === 1 && onShown) scheduleOnRN(onShown, true);
      })
    );
  }, [focusMode, reduceMotion, fade, onShown]);

  return useAnimatedStyle(() => ({ opacity: fade.value }));
}

/** `useFocusFade` for something tapped: out of reach as soon as it starts to go, and back in reach only once it has faded in. */
export function useReachFade(shown: boolean) {
  const [arrived, setArrived] = useState(shown);
  if (!shown && arrived) setArrived(false);
  const style = useFocusFade(!shown, setArrived);
  return { style, pointerEvents: shown && arrived ? undefined : ("none" as const) };
}
