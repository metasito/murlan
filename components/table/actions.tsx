// The table's keys: GIOCA, PASSA, and Riprova while the link is lost.
//
// Their face and their press are the shared key's; what is the table's is the size, the refusal and the turn round GIOCA.
import type { ReactNode } from "react";
import { StyleSheet, Pressable, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type AnimatedStyle, type SharedValue } from "react-native-reanimated";
import { KeyFace, KEY_CORNER, KEY_TRAVEL } from "@/components/parts/GoldButton";
import { useSink } from "@/components/parts/press";
import { KeyClock } from "./keyClock";
import { useClockFade } from "./useClockFade";
import type { CountdownClock } from "./countdown";
import { TableText } from "./TableText";
import { a11yHidden, a11yShortcuts, a11yState } from "@/lib/a11y";
import { KEY_SHORTCUTS } from "./tableKeys";
import { useTranslation } from "@/lib/i18n";
import { Enamel, Font, Highlight, Layer, Radius, Spacing, TableLook } from "@/lib/theme";
import type { GiocaFace } from "@/lib/table/stagedPlay";
import { tableFontSize } from "@/components/cardFaceModel";
import { KEY_BORDER, KEY_SIDE, KEY_SUB_FS } from "@/components/seatLayout";

const LABEL_FS = 19;
/** Smaller than the one-word keys': the retry's words are the longest a key carries. */
const RETRY_LABEL_FS = 13;
/** How much of its side a key shows under its box, `KeyFace`'s own. */
const SIDE = KEY_SIDE;
/** How much larger GIOCA stands for a moment as it comes alive. */
const SWELL = 0.07;
/** The line round PASSA that holds its shape on a red room, and wider as the only move left; gold is the turn's. */
const LINE = { all: 1.25, onlyMove: 2.5 };

interface KeySize {
  /** The key's height, never under a comfortable thumb. */
  size: number;
  width: number;
  scale: number;
}

const keyFill = ({ size, scale }: Pick<KeySize, "size" | "scale">): ViewStyle => ({ position: "absolute", left: 0, right: 0, top: 0, height: size + SIDE * scale });

/** Everything a key's face holds: its flash behind, its words over it. */
function OnKey({ scale, flashStyle, children, ...hidden }: { scale: number; flashStyle?: AnimatedStyle<ViewStyle>; children: ReactNode } & ReturnType<typeof a11yHidden>) {
  return (
    <>
      {flashStyle && <Animated.View pointerEvents="none" style={[styles.flash, { borderRadius: Radius.key * scale }, flashStyle]} />}
      <View {...hidden} style={styles.words}>{children}</View>
    </>
  );
}

const keyBox = ({ size, width }: Pick<KeySize, "size" | "width">) => ({ width, height: size });

export function GiocaButton({
  face,
  rejectX,
  flashStyle,
  swell,
  onPress,
  a11yLabel,
  label,
  sub,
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
  /** What the tap would play or give, under the label. */
  sub: string | null;
}) {
  const ready = face === "ready";
  // Gated on the turn, not on the staged play: a press with nothing legal
  // selected is answered by the reject shake and the hint, so it has to feel
  // like a press first.
  const { sunk, sink } = useSink(KEY_TRAVEL * scale);
  const tone = ready ? "gold" : "off";
  const pose = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }, { scale: 1 + SWELL * swell.value }] }));
  const { shown: ring, opacity: ringFade } = useClockFade(clock, () => "mine");

  return (
    // Named so a device hierarchy can say whether the wrapper or the control
    // inside it is what went missing (#685).
    <Animated.View testID="btn-gioca-box" style={[keyBox({ size, width }), pose]}>
      <Pressable
        testID="btn-gioca"
        onPress={onPress}
        onPressIn={face === "dim" ? undefined : sink.onPressIn}
        onPressOut={sink.onPressOut}
        style={styles.target}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.play)}
        // No `disabled` state, on either platform: an illegal play is answered
        // with the shake and the spoken reason rather than ignored, so the
        // control is operable and its name is what carries the refusal.
        {...a11yState({ role: "button" })}
      >
        <KeyFace tone={tone} k={scale} sunk={sunk} testID={`gioca-face-${face}`} style={keyFill({ size, scale })}>
          <OnKey {...a11yHidden()} scale={scale} flashStyle={flashStyle}>
            <TableText style={[styles.label, ready ? styles.goldLabel : styles.offLabel, { fontSize: tableFontSize(LABEL_FS, scale) }]}>{label}</TableText>
            {ready && sub !== null && (
              <TableText testID="btn-gioca-sub" numberOfLines={2} style={[styles.sub, { fontSize: tableFontSize(KEY_SUB_FS, scale) }]}>
                {sub}
              </TableText>
            )}
          </OnKey>
        </KeyFace>
      </Pressable>
      {ring && <KeyClock clock={ring.countdown} timed={ring.timed} fade={ringFade} width={width} height={size + SIDE * scale} corner={KEY_CORNER * scale} scale={scale} />}
    </Animated.View>
  );
}

/** The way back while the link is lost: GIOCA's place, its outlined face, since a tap here is a retry and no play. */
export function RetryKey({ onPress, label, size, width, scale }: KeySize & { onPress: () => void; label: string }) {
  const { sunk, sink } = useSink(KEY_TRAVEL * scale);
  return (
    <View testID="btn-retry-box" style={keyBox({ size, width })}>
      <Pressable
        testID="btn-retry"
        onPress={onPress}
        onPressIn={sink.onPressIn}
        onPressOut={sink.onPressOut}
        style={styles.target}
        accessibilityLabel={label}
        {...a11yState({ role: "button" })}
      >
        <KeyFace tone="off" k={scale} sunk={sunk} style={keyFill({ size, scale })}>
          <OnKey {...a11yHidden()} scale={scale}>
            <TableText style={[styles.label, styles.offLabel, styles.retryLabel, { fontSize: tableFontSize(RETRY_LABEL_FS, scale) }]}>{label}</TableText>
          </OnKey>
        </KeyFace>
      </Pressable>
    </View>
  );
}

export function PassaButton({
  canPass,
  turn,
  onlyMove,
  flashStyle,
  rejectX,
  onPress,
  a11yLabel,
  size,
  width,
  scale,
}: KeySize & {
  canPass: boolean;
  /** The turn is the viewer's: the key answers a press, with the pass or with the reason it refuses. */
  turn: boolean;
  /** Owned by GameTable — driven by the reject shake. */
  rejectX: SharedValue<number>;
  /** The rules leave the viewer nothing to play, so PASSA carries the turn on its own. */
  onlyMove: boolean;
  flashStyle: AnimatedStyle<ViewStyle>;
  onPress: () => void;
  a11yLabel: string;
}) {
  const { t } = useTranslation();
  const { sunk, sink } = useSink(KEY_TRAVEL * scale);
  const tone = canPass ? "red" : "redOff";
  const line = (onlyMove ? LINE.onlyMove : LINE.all) * scale;
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }] }));

  return (
    <Animated.View testID="btn-passa-box" style={[keyBox({ size, width }), shake]}>
      <Pressable
        testID="btn-passa"
        onPress={onPress}
        onPressIn={sink.onPressIn}
        onPressOut={sink.onPressOut}
        disabled={!turn}
        style={styles.target}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.pass)}
        // Operable on the viewer's turn even when leading: the press is answered with the
        // shake and the reason, which the name carries.
        {...a11yState({ role: "button", disabled: !turn })}
      >
        {canPass && <View testID="btn-passa-surface" style={[styles.line, { inset: -line, bottom: -line - SIDE * scale, borderWidth: line, borderRadius: KEY_CORNER * scale + line }]} />}
        <KeyFace tone={tone} k={scale} sunk={sunk} style={keyFill({ size, scale })}>
          <OnKey {...a11yHidden()} scale={scale} flashStyle={flashStyle}>
            <TableText style={[styles.label, canPass ? styles.redLabel : styles.redOffLabel, { fontSize: tableFontSize(LABEL_FS, scale) }]}>{t("gameTable.passLabel")}</TableText>
          </OnKey>
        </KeyFace>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  target: { flex: 1 },
  line: { position: "absolute", borderColor: TableLook.ivory },
  words: { alignSelf: "stretch", flex: 1, alignItems: "center", justifyContent: "center", gap: Spacing.xxs, zIndex: Layer.table },
  label: { fontFamily: Font.display },
  goldLabel: { color: Enamel.gold.ink },
  offLabel: { color: Enamel.off.ink },
  redLabel: { color: Enamel.red.ink },
  redOffLabel: { color: Enamel.redOff.ink },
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
  retryLabel: { color: Enamel.slab.ink, textAlign: "center", paddingHorizontal: Spacing.xs },
});
