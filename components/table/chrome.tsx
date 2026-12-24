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
  pressDim,
  Spacing,
  Layer,
  TableLook,
  Tracking,
} from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { keyScale, TOP_ROW_H, TOP_ROW_RADIUS } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import type { Channel } from "@/lib/harnessChannels";
import { scheduleOnRN } from "react-native-worklets";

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
  const slot = ({ x, y, w, h }: Rect) => [railStyles.slot, { left: x, top: y, width: w, height: h }];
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

/** One corner key: a plate as tall as the top row, in the middle of a touch target never under 44pt. */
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
  const plate = TOP_ROW_H * u;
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
      style={pressDim([railStyles.target, { width: size, height: size }])}
    >
      <View style={[railStyles.knob, { width: plate, height: plate, borderRadius: TOP_ROW_RADIUS * u, boxShadow: `0px ${KNOB_SHADE.y * u}px ${KNOB_SHADE.blur * u}px ${TableLook.shade}` }]}>
        {children}
      </View>
    </Pressable>
  );
}

const KNOB_SHADE = { y: 3, blur: 7 };
/** Over the felt and the seats, under the banners and the overlays. */
const RAIL_Z = Layer.rail;

const railStyles = StyleSheet.create({
  rail: { ...StyleSheet.absoluteFill, zIndex: RAIL_Z, pointerEvents: "box-none" },
  slot: { position: "absolute" },
  target: { alignItems: "center", justifyContent: "center" },
  knob: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: TableLook.ink,
    borderWidth: 1,
    borderColor: TableLook.inkEdge,
  },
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

/** `level` is the opacity it stands at while shown; `rise` how far up it comes as it fades in. */
interface Fade {
  level?: number;
  rise?: number;
  ms?: number;
}

/**
 * The HUD chips and the reactions trigger fade rather than vanish under focus
 * mode — kept mounted throughout, so a timer or an in-flight animation living
 * inside them (the turn countdown included) is never torn down and restarted
 * by a toggle that is about decluttering the felt, not about the turn itself.
 */
export function useFocusFade(focusMode: boolean, onShown?: (shown: true) => void, { level = 1, rise = 0, ms = Motion.duration.travel }: Fade = {}) {
  const fade = useOwnedValue(focusMode ? 0 : level);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    const target = focusMode ? 0 : level;
    if (reduceMotion) {
      cancelAnimation(fade);
      fade.set(target);
      if (!focusMode && onShown) onShown(true);
      return;
    }
    fade.set(
      withTiming(target, { duration: ms }, (finished) => {
        if (finished && !focusMode && onShown) scheduleOnRN(onShown, true);
      })
    );
  }, [focusMode, level, ms, reduceMotion, fade, onShown]);

  return useAnimatedStyle(() => (rise ? { opacity: fade.value, transform: [{ translateY: (1 - fade.value) * rise }] } : { opacity: fade.value }));
}

/** `useFocusFade` for something tapped: out of reach as soon as it starts to go, and back in reach only once it has faded in. */
export function useReachFade(shown: boolean, fade?: Fade) {
  const [arrived, setArrived] = useState(shown);
  if (!shown && arrived) setArrived(false);
  const style = useFocusFade(!shown, setArrived, fade);
  return { style, pointerEvents: shown && arrived ? undefined : ("none" as const) };
}
