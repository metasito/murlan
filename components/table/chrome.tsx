import { useEffect, useState, type ReactNode } from "react";
import { View, StyleSheet, type AccessibilityProps, type ViewProps } from "react-native";
import {
  useAnimatedStyle,
  withTiming,
  cancelAnimation,
  ReduceMotion,
} from "react-native-reanimated";
import {
  Colors,
  Font,
  FontSize,
  Motion,
  motionMs,
  Spacing,
  Layer,
  Tracking,
} from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { SlabKey } from "@/components/parts/Slab";
import { keyScale, TOP_ROW_RADIUS, topRowH } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import type { Channel } from "@/lib/harnessChannels";
import { scheduleOnRN } from "react-native-worklets";
import { boxStyle } from "@/components/boxStyle";

/**
 * A sentence for the browser harness, on a channel lib/harnessChannels.ts registers. Not a
 * label: a container that cannot be `accessible` names no reader. The cast is for web-only `dataSet`.
 */
export const harnessState = <S extends Partial<Record<Channel, string>>>(
  state: S & Record<Exclude<keyof S, Channel>, never>,
) => ({ dataSet: state }) as ViewProps;

// ─── Corner keys ─────────────────────────────────────────────────────────────

/** The corner keys stay reachable behind a layer that traps focus (lib/a11y.tsx). */
export const RAIL_TESTID = "control-rail";

/** The table's own keys, at the two ends of its top row: `menu` at the left, `extra` at the right where the table has one. */
export function ControlRail({
  corners,
  menu,
  extra,
  veiled,
}: {
  /** `tableLayout`'s own, each a full touch target. */
  corners: { menu: Rect; reactions: Rect | null };
  menu: ReactNode;
  extra?: ReactNode;
  /**
   * The keys answer to a cover that paints over them, and deliberately not to
   * the settings sheet — the sheet is closed by the menu key, so
   * veiling it there would shut the reader inside with no way out.
   */
  veiled?: AccessibilityProps;
}) {
  const slot = (at: Rect) => [railStyles.slot, boxStyle(at)];
  return (
    <View testID={RAIL_TESTID} style={railStyles.rail} {...veiled}>
      <View style={slot(corners.menu)}>{menu}</View>
      {corners.reactions && <View style={slot(corners.reactions)}>{extra}</View>}
    </View>
  );
}

/** What a corner key is drawn at: its touch target, and the table's scale its plate follows. */
export interface KnobSize {
  size: number;
  scale: number;
}

/** One corner key: a slab as tall as the top row, in the middle of its touch target. */
export function RailKnob({
  onPress,
  a11yLabel,
  size,
  scale,
  expanded,
  disabled,
  testID,
  children,
}: KnobSize & {
  onPress: () => void;
  a11yLabel: string;
  /** Set on a knob that opens something beside it — the settings sheet. */
  expanded?: boolean;
  disabled?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  const u = keyScale(scale);
  return (
    <SlabKey
      testID={testID}
      k={u}
      corner={TOP_ROW_RADIUS}
      plate={topRowH(u)}
      label={a11yLabel}
      onPress={onPress}
      expanded={expanded}
      disabled={disabled}
      style={{ width: size, height: size }}
    >
      {children}
    </SlabKey>
  );
}

/** Over the felt and the seats, under the banners and the overlays. */
const RAIL_Z = Layer.rail;

const railStyles = StyleSheet.create({
  rail: { ...StyleSheet.absoluteFill, zIndex: RAIL_Z, pointerEvents: "box-none" },
  slot: { position: "absolute" },
});

// ─── Portrait overlay ─────────────────────────────────────────────────────────

export const portraitOverlayStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.bg,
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
    fontFamily: Font.tableBold,
    fontSize: FontSize.xl,
    color: Colors.text,
    letterSpacing: Tracking.title,
    textAlign: "center",
  },
  sub: {
    fontFamily: Font.tableText,
    color: Colors.textSecondary,
    textAlign: "center",
  },
});

// ─── Shared table styles ──────────────────────────────────────────────────────

export const sharedTableStyles = StyleSheet.create({
  tableOverlay: {
    position: "absolute",
    overflow: "visible",
  },
  tableContent: { flex: 1 },
  topSection: { position: "absolute" },
  midSection: { position: "absolute" },
  seat: { position: "absolute" },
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
  const fade = useOwnedValue(focusMode ? 0 : 1);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    const target = focusMode ? 0 : 1;
    if (reduceMotion) {
      cancelAnimation(fade);
      fade.set(target);
      if (!focusMode && onShown) onShown(true);
      return;
    }
    fade.set(
      withTiming(target, { duration: Motion.duration.travel }, (finished) => {
        if (finished && !focusMode && onShown) scheduleOnRN(onShown, true);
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

/** How much of a key is left where it only keeps its place. */
const KEY_RESTS = 0.35;

/** A key's light: whole while it is `asked` for, a shade in its place while it only `stands`, else gone. It answers from the moment it is asked for. */
export function useKeyLight(asked: boolean, stands: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const to = asked ? 1 : stands ? KEY_RESTS : 0;
  const light = useOwnedValue(to);
  useEffect(() => {
    light.set(withTiming(to, { duration: motionMs("tap", reduceMotion), reduceMotion: ReduceMotion.Never }));
  }, [to, reduceMotion, light]);
  return { style: useAnimatedStyle(() => ({ opacity: light.value })), pointerEvents: asked ? undefined : ("none" as const) };
}
