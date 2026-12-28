import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { NoticePalette } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { DIAGNOSTICS, diag, type DiagRows } from "@/lib/diagnostics";
import { clocked } from "./noticeClock";
import { Slab } from "@/components/parts/Slab";
import { TableText } from "./TableText";
import {
  NOTICES,
  noticeBox,
  noticeRise,
  noticeTiming,
  NOTICE_FACES,
  noticeRun,
  type KindTone,
  type NoticeBox,
  type NoticeKind,
  type NoticeShape,
} from "./noticeModel";
import { PLATE_BORDER } from "./noticeWidth";

type Paint = {
  fill: string;
  edge: string;
  ink: string;
  strong: string;
  dot?: { color: string };
};

// A one-off: how often diagnostics read the calm dot, not a motion the player sees.
// `noticeTiming` already answers the app's preference. Left to the root's ReduceMotion.Always, a
// sequence skips every leg but its last, and a float never shows at all.
const ANSWERED = ReduceMotion.Never;

const Ink = createContext<{ paint: Paint; box: NoticeBox } | null>(null);

/** Which stage a notice's diagnostics rows come from: the bench's gallery, or the table when unset. */
export const NoticeSource = createContext<DiagRows["notice"]["src"]>(undefined);

type Probe = { kind: NoticeKind; shape: NoticeShape; src: DiagRows["notice"]["src"] };

function probed<T>(
  animation: T,
  probe: Probe,
  phase: DiagRows["notice"]["phase"],
  logged?: () => void,
  live?: { current: boolean }
): T {
  if (!DIAGNOSTICS) return animation;
  return clocked(animation, (ms, dt) => {
    if (live && !live.current) return;
    diag({ k: "notice", t: performance.now(), ...probe, phase, ms, dt });
    logged?.();
  });
}

export function TableNotice<K extends NoticeKind>({
  kind,
  tone,
  scale,
  room,
  shown = true,
  still = false,
  hold: readFor,
  onGone,
  children,
}: {
  kind: K;
  tone: KindTone<K>;
  scale: number;
  /** The widest the table lets the plate be; its words give way to the clock and the dot. */
  room?: number;
  shown?: boolean;
  /** Shown on the frame it mounts and gone on the frame it hides: for a notice another clock times. */
  still?: boolean;
  /** A float held as long as its words take to read, in place of a mark's glance. */
  hold?: number;
  /** Told on the JS thread once a held float has faded out, never if it is cut short. */
  onGone?: () => void;
  children: ReactNode;
}) {
  const shape: NoticeShape = NOTICES[kind].shape;
  const paint = (NoticePalette[shape] as Record<string, Paint>)[tone];
  const box = useMemo(() => noticeBox(kind, scale, room), [kind, scale, room]);
  const reduceMotion = usePrefersReducedMotion();
  const { enter, hold, exit } = noticeTiming(shape, reduceMotion);
  const rise = noticeRise(scale, reduceMotion);
  const held = shape === "float" ? (readFor ?? hold) : null;
  const src = useContext(NoticeSource);

  const life = useSharedValue(still && shown ? 1 : 0);
  const risen = useSharedValue(still ? 1 : 0);
  const wasShown = useRef(false);
  const up = useRef<{ at: number; probe: Probe } | null>(null);
  // An exit report reaches JS a hop after its last frame; one landing after `unmounted` was written would be a second row.
  const mounted = useRef(true);
  useEffect(() => {
    const leaving = wasShown.current && !shown;
    const arriving = !wasShown.current && shown;
    wasShown.current = shown;
    const probe = { kind, shape, src };
    if (still) {
      up.current = null;
      life.value = shown ? 1 : 0;
      if (DIAGNOSTICS && arriving) diag({ k: "notice", t: performance.now(), ...probe, phase: "still", ms: 0, dt: 0 });
      return;
    }
    if (arriving) up.current = { at: performance.now(), probe };
    const exited = () => {
      up.current = null;
    };
    const fadeIn = withTiming(1, { duration: enter, reduceMotion: ANSWERED });
    const entrance = arriving ? probed(fadeIn, probe, "enter") : fadeIn;
    const out = withTiming(0, { duration: exit, reduceMotion: ANSWERED });
    const outThenGone = withTiming(0, { duration: exit, reduceMotion: ANSWERED }, (finished) => {
      if (finished && onGone) scheduleOnRN(onGone);
    });
    life.value = held !== null && shown
      ? withSequence(ANSWERED, entrance, withTiming(1, { duration: held, reduceMotion: ANSWERED }), probed(outThenGone, probe, "exit", exited, mounted))
      : shown ? entrance : leaving ? probed(out, probe, "exit", exited, mounted) : out;
    if (shown) {
      risen.value = 0;
      risen.value = withTiming(1, { duration: enter, reduceMotion: ANSWERED });
    }
    return () => {
      cancelAnimation(life);
      cancelAnimation(risen);
    };
  }, [shown, still, held, enter, exit, life, risen, kind, shape, src, onGone]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const arrived = up.current;
      if (!DIAGNOSTICS || !arrived) return;
      const t = performance.now();
      diag({ k: "notice", t, ...arrived.probe, phase: "unmounted", ms: t - arrived.at, dt: 0 });
    };
  }, []);
  const motion = useAnimatedStyle(() => ({
    opacity: life.value,
    transform: [{ translateY: (1 - risen.value) * rise }],
  }));

  const ink = useMemo(() => ({ paint, box }), [paint, box]);
  const floats = shape === "float";
  const plated = floats || (shape === "bar" && box.radius > 0);
  return (
    <Animated.View
      testID={`notice-${kind}`}
      pointerEvents="none"
      style={[
        styles.plate,
        {
          height: box.height,
          paddingHorizontal: box.padX,
          paddingVertical: box.padY,
          gap: box.gap,
          borderRadius: box.radius,
          borderColor: paint.edge,
        },
        !plated && { backgroundColor: paint.fill },
        box.minHeight !== undefined && { minHeight: box.minHeight },
        box.maxWidth !== undefined && { maxWidth: box.maxWidth },
        shape === "bar" && styles.bare,
        motion,
      ]}
    >
      {plated && <Slab k={scale} corner={box.radius / scale} style={floats && !paint.dot ? styles.overBorder : StyleSheet.absoluteFill} />}
      <Ink.Provider value={ink}>{children}</Ink.Provider>
    </Animated.View>
  );
}

export function useInk(what: string) {
  const ink = useContext(Ink);
  if (!ink) throw new Error(`${what} is drawn inside a TableNotice`);
  return ink;
}

export function NoticeDot({ testID }: { testID?: string }) {
  const { paint, box } = useInk("NoticeDot");
  const dot = paint.dot;
  if (!dot) throw new Error("this notice's tone paints no dot");
  return <View testID={testID} style={{ width: box.dot, height: box.dot, borderRadius: box.dot / 2, backgroundColor: dot.color }} />;
}

export function NoticeText({
  strong = false,
  whole = false,
  align,
  testID,
  size,
  children,
}: {
  strong?: boolean;
  /** Words that always fit. Clamped to a line, the web clips them at a whole pixel, which cuts the last letter of a word centred on a fraction of one. */
  whole?: boolean;
  align?: "left" | "right";
  testID?: string;
  /** One line of words sized to their room, in place of the plate's own. */
  size?: { fontSize: number; lineHeight: number };
  children: ReactNode;
}) {
  const { paint, box } = useInk("NoticeText");
  const role = strong ? "strong" : "text";
  const run = noticeRun(box, role);
  return (
    <TableText
      numberOfLines={whole ? undefined : size ? 1 : box.lines}
      testID={testID}
      style={[
        styles.text,
        NOTICE_FACES[run.face],
        run.tabular && styles.strong,
        {
          color: strong ? paint.strong : paint.ink,
          fontSize: size?.fontSize ?? (strong ? box.strongFontSize : box.fontSize),
          letterSpacing: strong ? box.strongTracking : box.tracking,
          lineHeight: size?.lineHeight ?? box.lineHeight,
          textAlign: align,
        },
      ]}
    >
      {children}
    </TableText>
  );
}


const styles = StyleSheet.create({
  plate: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: PLATE_BORDER,
  },
  bare: { borderWidth: 0 },
  overBorder: { position: "absolute", inset: -PLATE_BORDER },
  text: {
    ...NOTICE_FACES.regular,
    flexShrink: 1,
    minWidth: 0,
  },
  strong: { fontVariant: ["tabular-nums"] },
});
