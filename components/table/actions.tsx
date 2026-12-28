// The table's keys: GIOCA, PASSA, and Riprova while the link is lost.
//
// Their face and their press are the shared key's; what is the table's is the size, the refusal and the turn round GIOCA.
import { useEffect, type ReactNode } from "react";
import { Platform, StyleSheet, Pressable, View, type ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, withDelay, withSequence, withTiming, type AnimatedStyle, type SharedValue } from "react-native-reanimated";
import { KeyFace, KEY_CORNER, KEY_TRAVEL, type KeyTone } from "@/components/parts/GoldButton";
import { useSink } from "@/components/parts/press";
import { KeyClock } from "./keyClock";
import { useClockFade } from "./useClockFade";
import { useVoteTallyCues, type VoteTally } from "./useVoteTallyCues";
import type { CountdownClock } from "./countdown";
import { TableText } from "./TableText";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { a11yHidden, a11yShortcuts, a11yState } from "@/lib/a11y";
import { KEY_SHORTCUTS } from "./tableKeys";
import { useTranslation } from "@/lib/i18n";
import { Colors, Enamel, Font, Highlight, Layer, motionMs, Radius, Spacing, TableLook, withAlpha } from "@/lib/theme";
import type { GiocaFace } from "@/lib/table/stagedPlay";
import { KEY_BORDER, KEY_SIDE } from "@/components/seatLayout";
import { keyLabelSize, keySubLine, keySubSize } from "./noticeWidth";
import { evenly } from "@/lib/evenly";

/**
 * Native caps a key's words so they shrink to the box rather than split a word
 * over lines. The web already sizes them to fit (`keyLabelSize`), never breaks a
 * word of its own accord, and a cap there only re-rasterises them: line-clamp
 * brought subpixel fringing to Passa/Gioca and moved the frozen look.
 */
const keyLines = (lines: number): number | undefined => (Platform.OS === "web" ? undefined : lines);
/** Smaller than the one-word keys': the retry's words are the longest a key carries. */
/** How much of its side a key shows under its box, `KeyFace`'s own. */
const SIDE = KEY_SIDE;
/** How much larger GIOCA stands for a moment as it comes alive. */
const SWELL = 0.04;
/** What of its light the words of a move keep while nobody has asked for them, and how long a refused press lights them. */
const ASKS = 0.7;
const REFUSED_FOR = 1200;
/** The ring round a key that is the viewer's to press but has nothing to play yet. */
const WAITING = withAlpha(TableLook.ivory, 0.55);
/** The mark of one player ready to go on. */
const MARK = 9;
/** The line round PASSA that holds its shape on a red room, and wider as the only move left; gold is the turn's. */
const LINE = { all: 1.25, onlyMove: 2.5 };

interface KeySize {
  /** The key's height, never under a comfortable thumb. */
  size: number;
  width: number;
  scale: number;
}

/** One of the table's keys, sinking under the finger; `children` are the words on it. */
function TableKey({ testID, faceTestID, tone, pose, flashStyle, behind, over, answers = true, down, onPress, a11yLabel, shortcuts, disabled, size, width, scale, children }: KeySize & {
  testID: string;
  faceTestID?: string;
  tone: KeyTone;
  pose?: AnimatedStyle<ViewStyle>;
  flashStyle?: AnimatedStyle<ViewStyle>;
  behind?: ReactNode;
  over?: ReactNode;
  /** Whether it sinks: a key may take a press it has nothing to answer with. */
  answers?: boolean;
  /** It stays down, as a toggle that is on; undefined where it is no toggle. */
  down?: boolean;
  onPress: () => void;
  a11yLabel: string;
  shortcuts?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { sunk, sink } = useSink(KEY_TRAVEL * scale, 0, down);
  return (
    // Named so a device hierarchy can say whether the wrapper or the control
    // inside it is what went missing (#685).
    <Animated.View testID={`${testID}-box`} style={[{ width, height: size }, pose]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={answers ? sink.onPressIn : undefined}
        onPressOut={sink.onPressOut}
        disabled={disabled}
        style={styles.target}
        accessibilityLabel={a11yLabel}
        {...(shortcuts && a11yShortcuts(shortcuts))}
        {...a11yState({ role: "button", disabled, selected: down })}
      >
        {behind}
        <KeyFace tone={tone} k={scale} sunk={sunk} testID={faceTestID} style={[styles.face, { height: size + SIDE * scale }]}>
          {flashStyle && <Animated.View pointerEvents="none" style={[styles.flash, { borderRadius: Radius.key * scale }, flashStyle]} />}
          <View {...a11yHidden()} style={styles.words}>{children}</View>
        </KeyFace>
      </Pressable>
      {over}
    </Animated.View>
  );
}

export function GiocaButton({
  face,
  rejectX,
  flashStyle,
  swell,
  onPress,
  a11yLabel,
  label,
  sub,
  refused,
  clock,
  size,
  width,
  scale,
}: KeySize & {
  face: GiocaFace;
  /** The viewer's turn, round the key; null while no move is asked of them. */
  clock: { countdown: CountdownClock; timed: boolean } | null;
  /** Owned by GameTable — driven by handlePlay's reject shake, not by press. */
  rejectX: SharedValue<number>;
  flashStyle: AnimatedStyle<ViewStyle>;
  /** 0 at rest, 1 at the height of the key's one swell as it comes alive. */
  swell: SharedValue<number>;
  onPress: () => void;
  a11yLabel: string;
  /** What the key reads. The exchange borrows this button, so not always PLAY. */
  label: string;
  /** What the tap would play or give, or what the move asks for instead, under the label. */
  sub: string | null;
  /** The last press refused, while what it asked for stands under the label: a new one lights those words. */
  refused: object | null;
}) {
  const ready = face === "ready";
  const pose = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }, ...evenly(1 + SWELL * swell.value)] }));
  const { shown: ring, opacity: ringFade } = useClockFade(clock, () => "mine");
  const reduceMotion = usePrefersReducedMotion();
  const lit = useOwnedValue(0);
  useEffect(() => {
    const ms = motionMs("tap", reduceMotion);
    lit.set(refused ? withSequence(ReduceMotion.Never, withTiming(1, { duration: ms }), withDelay(REFUSED_FOR, withTiming(0, { duration: ms }), ReduceMotion.Never)) : 0);
  }, [refused, reduceMotion, lit]);
  const asking = useAnimatedStyle(() => ({ opacity: ASKS + (1 - ASKS) * lit.value }));

  return (
    <TableKey
      testID="btn-gioca"
      faceTestID={`gioca-face-${face}`}
      tone={ready ? "gold" : "off"}
      pose={pose}
      flashStyle={flashStyle}
      // Gated on the turn, not on the staged play: a press with nothing legal selected is answered by the
      // reject shake and the spoken reason, so it feels like a press first, and is never `disabled`.
      answers={face !== "dim"}
      onPress={onPress}
      a11yLabel={a11yLabel}
      shortcuts={KEY_SHORTCUTS.play}
      size={size}
      width={width}
      scale={scale}
      over={ring && <KeyClock clock={ring.countdown} timed={ring.timed} fade={ringFade} width={width} height={size + SIDE * scale} corner={KEY_CORNER * scale} scale={scale} colour={ready ? TableLook.gold : WAITING} />}
    >
      <TableText numberOfLines={keyLines(1)} style={[styles.label, ready ? styles.goldLabel : styles.offLabel, { fontSize: keyLabelSize(label, width, scale) }]}>{label}</TableText>
      {sub !== null && (
        <Animated.View style={!ready && asking}>
          <TableText testID="btn-gioca-sub" numberOfLines={2} style={[styles.sub, !ready && styles.asks, { fontSize: keySubSize(scale), lineHeight: keySubLine(scale) }]}>
            {sub}
          </TableText>
        </Animated.View>
      )}
    </TableKey>
  );
}

/** On from a round, where GIOCA stood: at a table of people it fills with a mark for each who is ready. */
export function OnwardKey({ ready, clock, onTouch, onPress, testID, a11yLabel, size, width, scale }: KeySize & {
  ready?: VoteTally;
  /** What is left before the table goes on by itself, round the key. It hurries only a vote: nothing is lost by letting the next deal come. */
  clock?: CountdownClock;
  /** Before the press is one: only a touch passes here. */
  onTouch?: () => void;
  onPress: () => void;
  testID: string;
  a11yLabel: string;
}) {
  const { t } = useTranslation();
  useVoteTallyCues(ready);
  const spent = ready?.voted ?? false;
  const mark = MARK * scale;
  return (
    <View onStartShouldSetResponderCapture={() => { onTouch?.(); return false; }}>
      <TableKey
        testID={testID}
        tone={spent ? "off" : "gold"}
        disabled={spent}
        onPress={onPress}
        a11yLabel={a11yLabel}
        size={size}
        width={width}
        scale={scale}
        over={clock && <KeyClock clock={clock} timed countsOut hurries={ready !== undefined} width={width} height={size + SIDE * scale} corner={KEY_CORNER * scale} scale={scale} colour={spent ? WAITING : TableLook.gold} />}
      >
        {spent ? (
          <TableText numberOfLines={keyLines(2)} style={[styles.sub, styles.asks, { fontSize: keySubSize(scale), lineHeight: keySubLine(scale) }]}>{t("roundOverOverlay.nextRoundWaiting", { count: ready!.votes, total: ready!.total })}</TableText>
        ) : (
          <TableText numberOfLines={keyLines(1)} style={[styles.label, styles.goldLabel, { fontSize: keyLabelSize(t("result.nextRound"), width, scale) }]}>{t("result.nextRound")}</TableText>
        )}
        {ready && (
          <View style={[styles.marks, { gap: mark / 2 }]}>
            {Array.from({ length: ready.total }, (_, i) => {
              const on = i < ready.votes;
              return <View key={i} testID={on ? "ready-mark" : "ready-mark-open"} style={[{ width: mark, height: mark, borderRadius: mark / 2 }, spent ? (on ? styles.markLit : styles.markDark) : on ? styles.markInk : styles.markPale]} />;
            })}
          </View>
        )}
      </TableKey>
    </View>
  );
}

export function PassaButton({
  canPass,
  answers,
  onlyMove,
  standing = null,
  flashStyle,
  rejectX,
  onPress,
  a11yLabel,
  size,
  width,
  scale,
}: KeySize & {
  canPass: boolean;
  /** A press meets something: the pass, the reason it is refused, or the pass that stands. */
  answers: boolean;
  /** Owned by GameTable — driven by the reject shake. */
  rejectX: SharedValue<number>;
  /** The pass that stands until the trick ends: on, or there to be had while another seat is on move. */
  standing?: "armed" | "offered" | null;
  /** The rules leave the viewer nothing to play, so PASSA carries the turn on its own. */
  onlyMove: boolean;
  flashStyle: AnimatedStyle<ViewStyle>;
  onPress: () => void;
  a11yLabel: string;
}) {
  const { t } = useTranslation();
  const armed = standing === "armed";
  const line = (onlyMove ? LINE.onlyMove : LINE.all) * scale;
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }] }));

  return (
    <TableKey
      testID="btn-passa"
      tone={canPass || armed ? "red" : "off"}
      pose={shake}
      flashStyle={flashStyle}
      behind={canPass && !armed && <View testID="btn-passa-surface" style={[styles.line, { inset: -line, bottom: -line - SIDE * scale, borderWidth: line, borderRadius: KEY_CORNER * scale + line }]} />}
      onPress={onPress}
      a11yLabel={a11yLabel}
      shortcuts={KEY_SHORTCUTS.pass}
      // Operable on the viewer's turn even when leading: the press is answered with the shake and the
      // reason, which the name carries.
      disabled={!answers}
      down={standing === null ? undefined : armed}
      size={size}
      width={width}
      scale={scale}
    >
      <TableText numberOfLines={keyLines(1)} style={[styles.label, canPass || armed ? styles.redLabel : standing ? styles.offLabel : styles.shutLabel, { fontSize: keyLabelSize(t("gameTable.passLabel"), width, scale) }]}>{t("gameTable.passLabel")}</TableText>
      {(armed || (standing !== null && onlyMove)) && <TableText testID="btn-passa-stands" numberOfLines={2} style={[styles.sub, styles.asks, { fontSize: keySubSize(scale), lineHeight: keySubLine(scale) }]}>{t("gameTable.passStands")}</TableText>}
    </TableKey>
  );
}

const styles = StyleSheet.create({
  target: { flex: 1 },
  face: { position: "absolute", left: 0, right: 0, top: 0 },
  line: { position: "absolute", borderColor: TableLook.ivory },
  words: { alignSelf: "stretch", flex: 1, alignItems: "center", justifyContent: "center", gap: Spacing.xxs, zIndex: Layer.table },
  label: { fontFamily: Font.display },
  goldLabel: { color: Enamel.gold.ink },
  offLabel: { color: Enamel.off.ink },
  marks: { flexDirection: "row" },
  markInk: { backgroundColor: Enamel.gold.ink },
  markPale: { backgroundColor: withAlpha(Enamel.gold.ink, 0.28) },
  markLit: { backgroundColor: TableLook.gold },
  markDark: { backgroundColor: withAlpha(TableLook.ivory, 0.28) },
  redLabel: { color: Enamel.red.ink },
  shutLabel: { color: Enamel.off.shut },
  // Sits behind the label, never over it: a wash on top of text would eat the
  // very contrast the flash is meant to draw attention to.
  flash: { ...StyleSheet.absoluteFill, zIndex: Layer.felt, backgroundColor: Highlight.clear },
  sub: {
    fontFamily: Font.tableSmall,
    color: TableLook.ink,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    paddingHorizontal: KEY_BORDER,
  },
  asks: { color: Colors.white },
});
