import { createContext, useContext, useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { LinearGradient } from "expo-linear-gradient";
import Svg from "react-native-svg";
import { a11yHidden } from "@/lib/a11y";
import { Colors, IconSize, type IconStep, Layer, makeShadow, NoticePalette, Scrim, TableLook, Type, withAlpha } from "@/lib/theme";
import { nameInitial } from "@/lib/game/initials";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useLoop, useOwnedValue } from "@/lib/motion";
import { DIAGNOSTICS, diag, type DiagRows } from "@/lib/diagnostics";
import { getCardDisplayRank, type Card, type Suit } from "@/lib/game/gameEngine";
import { clocked } from "./noticeClock";
import { SuitShape, useSuitColors } from "@/components/CardView";
import { TableText } from "./TableText";
import {
  barCard,
  BAR_NAME_LINE,
  NOTICES,
  noticeBlink,
  BADGE,
  RESULT_MEDAL,
  noticeBox,
  noticeGlow,
  noticeRise,
  noticeTiming,
  mockupPx,
  NOTICE_FACES,
  NOTICE_KEY,
  noticeRun,
  panelLine,
  panelParts,
  type KindTone,
  type NoticeBox,
  type NoticeKind,
  type NoticeShape,
  type PanelLine,
} from "./noticeModel";
import { PLATE_BORDER } from "./noticeWidth";
import { ResultMedal, type Metal } from "./medal";
import { PILL_SHADOW } from "./scorePillModel";

type Paint = {
  fill: string;
  edge: string;
  ink: string;
  strong: string;
  warn?: string;
  glow?: { color: string; opacity: number };
  dot?: { color: string; glow?: number };
  quiet?: string;
  hairline?: string;
  drain?: { track: string; run: string };
};

const CARD_FACE = [Colors.cardPaper, Colors.cardPaperMid, Colors.cardPaperEdge] as const;
const CARD_FACE_STOPS = [0, 0.55, 1] as const;
const DISC_FILL = [Colors.seatDisc, Colors.seatDiscDeep] as const;
const PLATE_SHADOW = withAlpha(Colors.shadow, PILL_SHADOW.alpha);
const DISC_GLOW = 10;
const BAR_SHADE = { y: 3, blur: 7 };
const DRAIN_H = 4;
/** A rank stands this close over its suit, in shares of its own size. */
const BAR_RANK_LINE = 0.95;
const TILE_SHADOW = 3;
const TILE_CAST = withAlpha(Colors.shadow, 0.5);
const SUIT_BOX = "-5.2 -5.2 10.4 10.4";
const DIM_Z = Layer.hint;
// A one-off: how often diagnostics read the calm dot, not a motion the player sees.
const DOT_SAMPLE_MS = 100;
// `noticeTiming` already answers the app's preference. Left to the root's ReduceMotion.Always, a
// sequence skips every leg but its last, and a float never shows at all.
const ANSWERED = ReduceMotion.Never;

const Ink = createContext<{ kind: NoticeKind; paint: Paint; box: NoticeBox; dotGlow: number; scale: number } | null>(null);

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
  size,
  shown = true,
  still = false,
  joins,
  hold: readFor,
  onGone,
  children,
}: {
  kind: K;
  tone: KindTone<K>;
  scale: number;
  /** The widest the table lets the plate be; its words give way to the clock and the dot. */
  room?: number;
  /** The plate's own box, whatever it holds. */
  size?: { w: number; h: number; lines: number };
  shown?: boolean;
  /** Shown on the frame it mounts and gone on the frame it hides: for a notice another clock times. */
  still?: boolean;
  /** The side a half of the bar meets the other on, drawn square. */
  joins?: "left" | "right";
  /** A float held as long as its words take to read, in place of a mark's glance. */
  hold?: number;
  /** Told on the JS thread once a held float has faded out, never if it is cut short. */
  onGone?: () => void;
  children: ReactNode;
}) {
  const shape: NoticeShape = NOTICES[kind].shape;
  const paint = (NoticePalette[shape] as Record<string, Paint>)[tone];
  const { w, h, lines } = size ?? {};
  const box = useMemo(() => {
    const own = noticeBox(kind, scale, room);
    return { ...own, width: w ?? own.width, height: h ?? own.height, lines: lines ?? own.lines };
  }, [kind, scale, room, w, h, lines]);
  const glow = noticeGlow(kind, tone, scale);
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

  const ink = useMemo(() => ({ kind, paint, box, dotGlow: glow.dot, scale }), [kind, paint, box, glow.dot, scale]);
  const panel = shape === "panel";
  const plated = shape === "bar" && box.radius > 0;
  const unit = mockupPx(1, scale);
  const { offsetY, blur } = PILL_SHADOW.lifted;
  return (
    <Animated.View
      testID={`notice-${kind}`}
      pointerEvents="none"
      style={[
        panel ? styles.panel : styles.plate,
        {
          height: box.height,
          paddingHorizontal: box.padX,
          paddingVertical: box.padY,
          gap: box.gap,
          borderRadius: box.radius,
          backgroundColor: paint.fill,
          borderColor: paint.edge,
        },
        box.minHeight !== undefined && { minHeight: box.minHeight },
        box.maxWidth !== undefined && { maxWidth: box.maxWidth },
        box.width !== undefined && { width: box.width },
        shape === "bar" && styles.bare,
        plated && { boxShadow: `inset 0px 0px 0px ${PLATE_BORDER}px ${paint.edge}, 0px ${BAR_SHADE.y * scale}px ${BAR_SHADE.blur * scale}px ${TableLook.shade}` },
        joins === "left" && styles.joinsLeft,
        joins === "right" && styles.joinsRight,
        paint.glow && makeShadow(paint.glow.color, 0, 0, paint.glow.opacity, glow.plate, 0),
        panel && {
          boxShadow: `${paint.hairline ? `inset 0px ${unit}px 0px ${paint.hairline}, ` : ""}0px ${offsetY * unit}px ${blur * unit}px ${PILL_SHADOW.spread * unit}px ${PLATE_SHADOW}`,
        },
        motion,
      ]}
    >
      <Ink.Provider value={ink}>{children}</Ink.Provider>
    </Animated.View>
  );
}

export function NoticeDim() {
  return <View pointerEvents="none" style={styles.dim} />;
}

export function useInk(what: string) {
  const ink = useContext(Ink);
  if (!ink) throw new Error(`${what} is drawn inside a TableNotice`);
  return ink;
}

export function NoticeDot({ testID, blink = false }: { testID?: string; blink?: boolean }) {
  const { kind, paint, box, dotGlow } = useInk("NoticeDot");
  const reduceMotion = usePrefersReducedMotion();
  const timing = blink ? noticeBlink(reduceMotion) : null;
  const opacity = useOwnedValue(1);
  const blinking = timing !== null;
  useLoop(opacity, blinking ? () => {
    let first: number | null = null;
    const halfEnded = (ms: number) => {
      if (first === null) {
        first = ms;
        return;
      }
      diag({ k: "blink", t: performance.now(), kind, period: first + ms });
      first = null;
    };
    const fade = withTiming(timing.dim, { duration: timing.half, easing: Easing.inOut(Easing.ease) });
    // `noticeBlink` already answers the app's preference; Reanimated's own reads the system's once, at load.
    return { cycle: DIAGNOSTICS ? clocked(fade, halfEnded) : fade, reverse: true, reduceMotion: ReduceMotion.Never };
  } : null, kind);
  useEffect(() => {
    if (blinking) return undefined;
    opacity.set(1);
    if (!DIAGNOSTICS || !blink) return undefined;
    const sample = () => diag({ k: "dot", t: performance.now(), kind, opacity: opacity.get() });
    sample();
    const every = setInterval(sample, DOT_SAMPLE_MS);
    return () => {
      clearInterval(every);
      sample();
    };
  }, [blinking, opacity, blink, kind]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const dot = paint.dot;
  if (!dot) throw new Error("this notice's tone paints no dot");
  return (
    <Animated.View
      testID={testID}
      style={[
        { width: box.dot, height: box.dot, borderRadius: box.dot / 2, backgroundColor: dot.color },
        dot.glow !== undefined && makeShadow(dot.color, 0, 0, dot.glow, dotGlow, 0),
        fade,
      ]}
    />
  );
}

export function NoticeLine({ line, children }: { line: PanelLine; children: ReactNode }) {
  const { paint, box, scale } = useInk("a panel part");
  const type = panelLine(line, scale);
  const run = noticeRun(box, line);
  return (
    <TableText
      style={[
        styles.line,
        NOTICE_FACES[run.face],
        line === "hint" && styles.hint,
        { color: line === "main" ? paint.ink : paint.quiet ?? paint.ink, fontSize: type.fontSize, letterSpacing: type.tracking },
      ]}
    >
      {children}
    </TableText>
  );
}

/** The viewer's own medal, struck on the ending's clock. */
export function NoticeMedal({ metal, order, ending }: { metal: Metal; order: number; ending: SharedValue<number> }) {
  const { scale } = useInk("a panel part");
  return <ResultMedal metal={metal} size={mockupPx(RESULT_MEDAL, scale)} order={order} ending={ending} />;
}

/** A hairline between two parts of a strip. */
export function NoticeRule() {
  const { paint } = useInk("a panel part");
  return <View style={[styles.rule, { backgroundColor: paint.edge }]} />;
}

export function NoticeName({ children }: { children: ReactNode }) {
  const { paint, box } = useInk("a panel part");
  const run = noticeRun(box, "name");
  return <TableText style={[NOTICE_FACES[run.face], { color: paint.strong }]}>{children}</TableText>;
}

export function NoticeTile({ rank, suit }: { rank: string; suit: Suit }) {
  const { box, scale } = useInk("a panel part");
  const run = noticeRun(box, "tile");
  const part = panelParts(scale);
  const unit = mockupPx(1, scale);
  const ink = useSuitColors()[suit];
  return (
    <LinearGradient
      testID="notice-tile"
      colors={CARD_FACE}
      locations={CARD_FACE_STOPS}
      start={{ x: 0.3, y: 0 }}
      end={{ x: 0.7, y: 1 }}
      style={[
        styles.tile,
        { minWidth: part.tile.width, minHeight: part.tile.height, borderRadius: part.tile.radius },
        { boxShadow: `0px ${part.tileLip}px 0px ${Colors.cardLip}, 0px ${unit}px ${TILE_SHADOW * unit}px ${TILE_CAST}` },
      ]}
    >
      <TableText style={[NOTICE_FACES[run.face], { color: ink, fontSize: part.tileFont }]}>{rank}</TableText>
      <Svg width={part.tileSuit} height={part.tileSuit} viewBox={SUIT_BOX} preserveAspectRatio="xMidYMid meet">
        <SuitShape suit={suit} color={ink} />
      </Svg>
    </LinearGradient>
  );
}

/** A play's cards in the bar, small: each its rank over its suit, or its first and last around a dash. */
export function NoticeCards({ cards, ends }: { cards: readonly Card[]; ends: boolean }) {
  const { paint, scale } = useInk("NoticeCards");
  const inks = useSuitColors();
  const at = barCard(scale);
  const card = (c: Card) => {
    const ink = c.suit ? inks[c.suit] : c.rank === "joker_colored" ? Colors.heart : Colors.spade;
    return (
      <View key={c.id} testID="notice-card" style={[styles.card, { width: at.w, height: at.h, borderRadius: at.radius }]}>
        {c.suit ? (
          <>
            <TableText style={[NOTICE_FACES.regular, { color: ink, fontSize: at.font, lineHeight: at.font * BAR_RANK_LINE }]}>{getCardDisplayRank(c.rank)}</TableText>
            <Svg width={at.suit} height={at.suit} viewBox={SUIT_BOX} preserveAspectRatio="xMidYMid meet">
              <SuitShape suit={c.suit} color={ink} />
            </Svg>
          </>
        ) : (
          <Ionicons name="star" size={mockupPx(IconSize.s, scale)} color={ink} {...a11yHidden()} />
        )}
      </View>
    );
  };
  return (
    <View style={[styles.cards, { gap: at.gap }]}>
      {ends ? (
        <>
          {card(cards[0])}
          <TableText style={[styles.cardsDash, NOTICE_FACES.bold, { color: paint.ink, fontSize: at.font, width: at.w / 2 }]}>–</TableText>
          {card(cards[cards.length - 1])}
        </>
      ) : (
        cards.map(card)
      )}
    </View>
  );
}

/** The last play's name, in the lines and size it was fitted in. */
export function NoticePlayName({ lines, size }: { lines: readonly string[]; size: number }) {
  const { paint, box } = useInk("NoticePlayName");
  return (
    <TableText
      numberOfLines={lines.length}
      style={[styles.text, NOTICE_FACES[noticeRun(box, "strong").face], { color: paint.strong, fontSize: size, lineHeight: lines.length > 1 ? size * BAR_NAME_LINE : undefined }]}
    >
      {lines.join("\n")}
    </TableText>
  );
}

/** The turn's clock along the plate's foot: `left` is the share of it still to run. */
export function NoticeDrain({ left }: { left: SharedValue<number> }) {
  const { paint, scale } = useInk("NoticeDrain");
  const run = useAnimatedStyle(() => ({ transform: [{ scaleX: left.value }] }));
  const onPlate = paint.drain ?? { track: TableLook.track.dark, run: TableLook.quiet };
  return (
    <View testID="turn-chip-drain" style={[styles.drain, { height: DRAIN_H * scale, backgroundColor: onPlate.track }]}>
      <Animated.View style={[styles.drained, { backgroundColor: onPlate.run }, run]} />
    </View>
  );
}

/** A word, or a name's `initial`, which it draws as the name's first letter. */
export function NoticeDisc({ children, initial }: { children?: ReactNode; initial?: string }) {
  const { paint, box, scale } = useInk("a panel part");
  const part = panelParts(scale);
  const run = noticeRun(box, initial === undefined ? "disc" : "initial");
  return (
    <LinearGradient
      testID="notice-disc"
      colors={DISC_FILL}
      start={{ x: 0.3, y: 0.25 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.disc,
        { width: part.disc, height: part.disc, borderRadius: part.disc / 2 },
        makeShadow(Colors.goldLit, 0, 0, 0.3, mockupPx(DISC_GLOW, scale), 0),
      ]}
    >
      <TableText style={[NOTICE_FACES[run.face], { color: paint.ink, fontSize: part.discFont }]}>
        {initial === undefined ? children : nameInitial(initial)}
      </TableText>
    </LinearGradient>
  );
}

export function NoticeText({
  strong = false,
  warn = false,
  align,
  testID,
  children,
}: {
  strong?: boolean;
  warn?: boolean;
  align?: "left" | "right";
  testID?: string;
  children: ReactNode;
}) {
  const { paint, box } = useInk("NoticeText");
  const role = strong ? "strong" : "text";
  const run = noticeRun(box, role);
  return (
    <TableText
      numberOfLines={box.lines}
      testID={testID}
      style={[
        styles.text,
        NOTICE_FACES[run.face],
        run.tabular && styles.strong,
        {
          color: warn ? (paint.warn ?? paint.strong) : strong ? paint.strong : paint.ink,
          fontSize: strong ? box.strongFontSize : box.fontSize,
          letterSpacing: strong ? box.strongTracking : box.tracking,
          lineHeight: box.lineHeight,
          textAlign: align,
        },
      ]}
    >
      {children}
    </TableText>
  );
}

/** A gold key inside the plate's run, naming the action a press on the plate takes. */
export function NoticeKey({ testID, children }: { testID?: string; children: ReactNode }) {
  const { box, scale } = useInk("NoticeKey");
  const run = noticeRun(box, "key");
  return (
    <TableText
      numberOfLines={1}
      testID={testID}
      style={[
        styles.text,
        NOTICE_FACES[run.face],
        run.upper && styles.keyCase,
        {
          color: Colors.badgeInk,
          backgroundColor: Colors.gold,
          fontSize: box.fontSize,
          lineHeight: box.lineHeight,
          letterSpacing: mockupPx(NOTICE_KEY.tracking, scale),
          paddingHorizontal: mockupPx(NOTICE_KEY.padX, scale),
          paddingVertical: mockupPx(NOTICE_KEY.padY, scale),
          borderRadius: mockupPx(NOTICE_KEY.radius, scale),
          overflow: "hidden",
        },
      ]}
    >
      {children}
    </TableText>
  );
}

/** A glyph beside the plate's words, one icon step in mockup px. */
export function NoticeGlyph({ name, step }: { name: ComponentProps<typeof Ionicons>["name"]; step: IconStep }) {
  const { paint, scale } = useInk("NoticeGlyph");
  return <Ionicons name={name} size={mockupPx(IconSize[step], scale)} color={paint.strong} {...a11yHidden()} />;
}

/** A count on gold at the plate's end, as `#turn u`. */
export function NoticeBadge({ children }: { children: ReactNode }) {
  const { box, scale } = useInk("NoticeBadge");
  const run = noticeRun(box, "badge");
  return (
    <View
      style={[
        styles.badge,
        { paddingHorizontal: mockupPx(BADGE.padX, scale), paddingVertical: mockupPx(BADGE.padY, scale), borderRadius: mockupPx(BADGE.radius, scale) },
      ]}
    >
      <TableText style={[NOTICE_FACES[run.face], run.tabular && styles.strong, { color: Colors.badgeInk, fontSize: box.fontSize, letterSpacing: mockupPx(BADGE.tracking, scale) }]}>
        {children}
      </TableText>
    </View>
  );
}

const styles = StyleSheet.create({
  keyCase: { textTransform: Type.key.textTransform },
  plate: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: PLATE_BORDER,
  },
  panel: { borderWidth: PLATE_BORDER },
  bare: { borderWidth: 0 },
  joinsLeft: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  joinsRight: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  cards: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  card: { alignItems: "center", justifyContent: "center", backgroundColor: TableLook.ivory },
  cardsDash: { textAlign: "center" },
  drain: { position: "absolute", left: 0, right: 0, bottom: 0, overflow: "hidden" },
  drained: { flex: 1, transformOrigin: "left center" },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: Scrim.medium, zIndex: DIM_Z },
  line: { ...NOTICE_FACES.regular },
  hint: { textAlign: "center" },
  rule: { width: PLATE_BORDER, alignSelf: "stretch" },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.cardEdge,
  },
  disc: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.goldLitDisc,
  },
  text: {
    ...NOTICE_FACES.regular,
    flexShrink: 1,
  },
  strong: { fontVariant: ["tabular-nums"] },
  badge: { backgroundColor: Colors.gold },
});
