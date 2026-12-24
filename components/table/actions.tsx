// The table's keys: GIOCA, PASSA, and Riprova while the link is lost.
//
// One object in three looks: a face standing on its own side, which a press sinks into.
import type { ReactNode } from "react";
import { StyleSheet, Pressable, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type AnimatedStyle, type SharedValue } from "react-native-reanimated";
import { TableText } from "./TableText";
import { a11yHidden, a11yShortcuts, a11yState } from "@/lib/a11y";
import { KEY_SHORTCUTS } from "./tableKeys";
import { useTranslation } from "@/lib/i18n";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Font, Highlight, Layer, Motion, Radius, Spacing, TableLook } from "@/lib/theme";
import type { GiocaFace } from "@/lib/table/stagedPlay";
import { tableFontSize } from "@/components/cardFaceModel";
import { KEY_ASPECT, KEY_BORDER, KEY_SUB_FS } from "@/components/seatLayout";

const LABEL_FS = 19;
/** Smaller than the one-word keys': the retry's words are the longest a key carries. */
const RETRY_LABEL_FS = 13;
/** How much of its side a key shows, and how far a press sinks the face into it. */
const SIDE = 6;
const SINK = 5;
const LIP = 1.5;
const SIDE_SHADE = { y: 5, blur: 9 };

/** A key whose tap is answered with a refusal is `Off`: its own colour, as an outline. */
const LOOKS = {
  gold: { face: TableLook.gold, side: TableLook.goldSide, edge: null },
  red: { face: Colors.danger, side: TableLook.redSide, edge: null },
  goldOff: { face: TableLook.off.face, side: TableLook.off.side, edge: TableLook.off.gold.edge },
  redOff: { face: TableLook.off.face, side: TableLook.off.side, edge: TableLook.off.red.edge },
} as const;

interface KeySize {
  /** The key's height, never under a comfortable thumb; it is `KEY_ASPECT` as wide. */
  size: number;
  scale: number;
}

/** A key's body: its side, and over it the face that a press sinks. `press` is 1 while a finger holds it down. */
function KeyBody({ look, press, size, scale, testID, edge, children }: KeySize & { look: keyof typeof LOOKS; press: SharedValue<number>; testID?: string; edge?: ViewStyle; children: ReactNode }) {
  const radius = Radius.key * scale;
  const { face, side, edge: outline } = LOOKS[look];
  const sink = useAnimatedStyle(() => ({ transform: [{ translateY: press.value * SINK * scale }] }));
  return (
    <>
      <View
        pointerEvents="none"
        style={[
          styles.side,
          { height: size + SIDE * scale, borderRadius: radius, backgroundColor: side, boxShadow: `0px ${SIDE_SHADE.y * scale}px ${SIDE_SHADE.blur * scale}px ${TableLook.shade}` },
        ]}
      />
      <Animated.View
        testID={testID}
        pointerEvents="none"
        style={[
          styles.face,
          { borderRadius: radius, backgroundColor: face },
          outline ? { borderColor: outline, borderWidth: LIP * scale } : { boxShadow: `inset 0px ${LIP * scale}px 0px ${TableLook.keyLip}` },
          edge,
          sink,
        ]}
      >
        {children}
      </Animated.View>
    </>
  );
}

/** A key's press: the value that sinks its face, held down while a finger is on it and `enabled`. */
function useKeyPress(enabled: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const press = useOwnedValue(0);
  const setPress = (down: boolean) => {
    if (!enabled) return;
    press.set(reduceMotion ? (down ? 1 : 0) : withTiming(down ? 1 : 0, { duration: Motion.duration.tap }));
  };
  return { press, setPress };
}

const keyBox = ({ size }: KeySize) => ({ width: size * KEY_ASPECT, height: size });

export function GiocaButton({
  face,
  rejectX,
  flashStyle,
  onPress,
  a11yLabel,
  label,
  sub,
  size,
  scale,
}: KeySize & {
  face: GiocaFace;
  /** Owned by GameTable — driven by handlePlay's reject shake, not by press. */
  rejectX: SharedValue<number>;
  flashStyle: AnimatedStyle<ViewStyle>;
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
  const { press, setPress } = useKeyPress(face !== "dim");
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }] }));

  return (
    // Named so a device hierarchy can say whether the wrapper or the control
    // inside it is what went missing (#685).
    <Animated.View testID="btn-gioca-box" style={[keyBox({ size, scale }), shake]}>
      <Pressable
        testID="btn-gioca"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        style={styles.target}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.play)}
        // No `disabled` state, on either platform: an illegal play is answered
        // with the shake and the spoken reason rather than ignored, so the
        // control is operable and its name is what carries the refusal.
        {...a11yState({ role: "button" })}
      >
        <KeyBody look={ready ? "gold" : "goldOff"} press={press} size={size} scale={scale} testID={`gioca-face-${face}`}>
          <Animated.View pointerEvents="none" style={[styles.flash, { borderRadius: Radius.key * scale }, flashStyle]} />
          <TableText {...a11yHidden()} style={[styles.label, ready ? styles.goldLabel : styles.offLabel, { fontSize: tableFontSize(LABEL_FS, scale) }]}>
            {label}
          </TableText>
          {ready && sub !== null && (
            <TableText testID="btn-gioca-sub" {...a11yHidden()} numberOfLines={2} style={[styles.sub, { fontSize: tableFontSize(KEY_SUB_FS, scale) }]}>
              {sub}
            </TableText>
          )}
        </KeyBody>
      </Pressable>
    </Animated.View>
  );
}

/** The way back while the link is lost: GIOCA's place, its outlined face, since a tap here is a retry and no play. */
export function RetryKey({ onPress, label, size, scale }: KeySize & { onPress: () => void; label: string }) {
  const { press, setPress } = useKeyPress(true);
  return (
    <View testID="btn-retry-box" style={keyBox({ size, scale })}>
      <Pressable
        testID="btn-retry"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        style={styles.target}
        accessibilityLabel={label}
        {...a11yState({ role: "button" })}
      >
        <KeyBody look="goldOff" press={press} size={size} scale={scale}>
          <TableText {...a11yHidden()} style={[styles.label, styles.offLabel, styles.retryLabel, { fontSize: tableFontSize(RETRY_LABEL_FS, scale) }]}>
            {label}
          </TableText>
        </KeyBody>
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
  const { press, setPress } = useKeyPress(turn);
  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: rejectX.value }] }));

  return (
    <Animated.View testID="btn-passa-box" style={[keyBox({ size, scale }), shake]}>
      <Pressable
        testID="btn-passa"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        disabled={!turn}
        style={styles.target}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.pass)}
        // Operable on the viewer's turn even when leading: the press is answered with the
        // shake and the reason, which the name carries.
        {...a11yState({ role: "button", disabled: !turn })}
      >
        <KeyBody look={canPass ? "red" : "redOff"} press={press} size={size} scale={scale} testID={canPass ? "btn-passa-surface" : undefined} edge={onlyMove ? styles.onlyMove : undefined}>
          <Animated.View pointerEvents="none" style={[styles.flash, { borderRadius: Radius.key * scale }, flashStyle]} />
          <TableText {...a11yHidden()} style={[styles.label, canPass ? styles.redLabel : styles.redOffLabel, { fontSize: tableFontSize(LABEL_FS, scale) }]}>
            {t("gameTable.passLabel")}
          </TableText>
        </KeyBody>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  target: { flex: 1 },
  side: { position: "absolute", top: 0, left: 0, right: 0 },
  face: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xxs,
  },
  onlyMove: { borderWidth: 2, borderColor: TableLook.gold },
  label: { zIndex: Layer.table, fontFamily: Font.title },
  goldLabel: { color: TableLook.ink },
  redLabel: { color: Colors.white },
  offLabel: { color: TableLook.off.gold.ink },
  redOffLabel: { color: TableLook.off.red.ink },
  // Sits behind the label, never over it: a wash on top of text would eat the
  // very contrast the flash is meant to draw attention to.
  flash: { ...StyleSheet.absoluteFill, zIndex: Layer.felt, backgroundColor: Highlight.clear },
  sub: {
    zIndex: Layer.table,
    fontFamily: Font.tableSmall,
    color: TableLook.ink,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    paddingHorizontal: KEY_BORDER,
  },
  retryLabel: { textAlign: "center", paddingHorizontal: Spacing.xs },
});
