// The table's two keys: GIOCA and PASSA.
//
// Both are the same bevelled object — a lit top edge, a face darkening
// downward, and a press that shrinks the whole key rather than dropping it a
// pixel or two, which at 64pt square would read as a jitter. They differ in
// their metal and in what a press means, so the shared parts are the styles
// below rather than a component with a variant prop.
import { useState } from "react";
import { View, StyleSheet, Pressable, PixelRatio, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { TableText } from "./TableText";
import { a11yHidden, a11yShortcuts, a11yState } from "@/lib/a11y";
import { KEY_SHORTCUTS } from "./tableKeys";
import { useTranslation } from "@/lib/i18n";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Colors, Font, Garnet, Gradient, Highlight, Layer, makeShadow, Motion, Radius, Shadow, Spacing, TopEdgeLight, Tracking, Type, withAlpha } from "@/lib/theme";
import type { GiocaFace } from "@/lib/table/stagedPlay";
import { keyLabelTracking, tableFontSize } from "@/components/cardFaceModel";
import { KEY_BORDER, KEY_SUB_FS } from "@/components/seatLayout";

const BTN_PRESS_SCALE = 0.94;

/** A key's press: down while a finger is on it and `enabled`, and the scale it shrinks to. */
function usePressScale(enabled: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const [pressed, setPressed] = useState(false);
  const press = useOwnedValue(0);
  const setPress = (down: boolean) => {
    if (!enabled) return;
    setPressed(down);
    press.set(reduceMotion ? (down ? 1 : 0) : withTiming(down ? 1 : 0, { duration: Motion.duration.tap }));
  };
  const scale = useDerivedValue(() => 1 - press.value * (1 - BTN_PRESS_SCALE));
  return { pressed, setPress, scale };
}
const BTN_LABEL_FS = 17;
const BTN_TRACKING = BTN_LABEL_FS * Tracking.caps;
const BTN_GLOW = 26;
/** Smaller than the one-word keys' and untracked: the retry's words are the longest a key carries. */
const RETRY_LABEL_FS = 12;

// Raked light across the gold surface: bright at the top-left corner, dropping
// to goldDark at the bottom-right. The table's most-pressed control is lit a
// step harder than a menu's (goldLit, not goldLight) because the felt behind it
// is darker than a menu's ground.
const GIOCA_GRADIENT = Gradient.playButton;
const GIOCA_GRADIENT_PRESSED = [Colors.gold, Colors.goldDark, Colors.goldDim] as const;
const GIOCA_GRADIENT_LOCATIONS = [0, 0.48, 1] as const;

// PASSA takes GIOCA's own construction — a lit top lip, a face darkening
// downward, a seated shadow — at lower luminance with the hue pulled to
// garnet, and no glow. Glow is reserved for the primary action, which is the
// whole reason red can sit here without shouting.
const PASS_GRADIENT = Gradient.garnet;
const PASS_GRADIENT_PRESSED = [Garnet.face, Garnet.deep, Garnet.base, Garnet.base] as const;
const PASS_GRADIENT_LOCATIONS = [0, 0.22, 0.6, 1] as const;

export function GiocaButton({
  face,
  rejectX,
  flashStyle,
  glowStyle,
  onPress,
  a11yLabel,
  label,
  sub,
  size,
  scale,
}: {
  face: GiocaFace;
  /** Owned by GameTable — driven by handlePlay's reject shake, not by press. */
  rejectX: SharedValue<number>;
  flashStyle: AnimatedStyle<ViewStyle>;
  glowStyle: AnimatedStyle<ViewStyle>;
  onPress: () => void;
  a11yLabel: string;
  /** What the key reads. The exchange borrows this button, so not always PLAY. */
  label: string;
  /** What the tap would play or give, under the label. */
  sub: string | null;
  /** The button is square, and never smaller than a comfortable thumb. */
  size: number;
  scale: number;
}) {
  const lit = face !== "dim";
  // Gated on the turn, not on the staged play: a press with nothing legal
  // selected is answered by the reject shake and the hint, so it has to feel
  // like a press first.
  const { pressed, setPress, scale: pressScale } = usePressScale(lit);
  const labelSize = { fontSize: tableFontSize(BTN_LABEL_FS, scale), letterSpacing: keyLabelTracking(BTN_TRACKING * scale, PixelRatio.getFontScale()) };

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: rejectX.value }, { scale: pressScale.value }],
  }));

  return (
    // Named so a device hierarchy can say whether the wrapper or the control
    // inside it is what went missing (#685).
    <Animated.View
      testID="btn-gioca-box"
      style={[
        styles.actionBtn,
        { width: size, height: size, borderRadius: Radius.key * scale },
        pressStyle,
      ]}
    >
      {face === "ready" && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.playBtnGlow,
            { borderRadius: Radius.key * scale },
            makeShadow(Colors.goldLit, 0, 0, 0.55, BTN_GLOW * scale, 0),
            glowStyle,
          ]}
        />
      )}
      <Pressable
        testID="btn-gioca"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        style={[styles.actionBtnInner, styles.playBtnFront]}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.play)}
        // No `disabled` state, on either platform: an illegal play is answered
        // with the shake and the spoken reason rather than ignored, so the
        // control is operable and its name is what carries the refusal.
        {...a11yState({ role: "button" })}
      >
        {face === "ready" ? (
          <LinearGradient
            testID="gioca-face-ready"
            colors={pressed ? GIOCA_GRADIENT_PRESSED : GIOCA_GRADIENT}
            locations={GIOCA_GRADIENT_LOCATIONS}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.35, y: 1 }}
            style={[styles.actionBtnFace, styles.playBtnFace, { borderRadius: Radius.key * scale }]}
          >
            <View pointerEvents="none" style={styles.btnTopHighlight} />
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, styles.btnFlash, flashStyle]}
            />
            <TableText {...a11yHidden()} style={[styles.actionBtnLabel, styles.playBtnLabel, labelSize]}>
              {label}
            </TableText>
            {sub !== null && (
              <TableText testID="btn-gioca-sub" {...a11yHidden()} numberOfLines={2} style={[styles.playBtnSub, { fontSize: tableFontSize(KEY_SUB_FS, scale) }]}>
                {sub}
              </TableText>
            )}
          </LinearGradient>
        ) : face === "soft" ? (
          <View testID="gioca-face-soft" style={[styles.actionBtnFace, styles.btnDimFace, styles.softFace, { borderRadius: Radius.key * scale }]}>
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, pressed ? styles.softWashPressed : styles.softWash]} />
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, styles.btnFlash, flashStyle]}
            />
            <TableText {...a11yHidden()} style={[styles.actionBtnLabel, styles.softLabel, labelSize]}>
              {label}
            </TableText>
          </View>
        ) : (
          <View testID="gioca-face-dim" style={[styles.actionBtnFace, styles.btnDimFace, { borderRadius: Radius.key * scale }]}>
            <TableText {...a11yHidden()} style={[styles.actionBtnLabel, styles.btnDimLabel, labelSize]}>
              {label}
            </TableText>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** The way back while the link is lost: GIOCA's place, its soft face, since a tap here is a retry and no play. */
export function RetryKey({ onPress, label, size, scale }: { onPress: () => void; label: string; size: number; scale: number }) {
  const { pressed, setPress, scale: pressScale } = usePressScale(true);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: pressScale.value }] }));
  return (
    <Animated.View testID="btn-retry-box" style={[styles.actionBtn, { width: size, height: size, borderRadius: Radius.key * scale }, pressStyle]}>
      <Pressable
        testID="btn-retry"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        style={styles.actionBtnInner}
        accessibilityLabel={label}
        {...a11yState({ role: "button" })}
      >
        <View style={[styles.actionBtnFace, styles.btnDimFace, styles.softFace, { borderRadius: Radius.key * scale }]}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, pressed ? styles.softWashPressed : styles.softWash]} />
          <TableText {...a11yHidden()} style={[styles.actionBtnLabel, styles.softLabel, styles.retryLabel, { fontSize: tableFontSize(RETRY_LABEL_FS, scale) }]}>
            {label}
          </TableText>
        </View>
      </Pressable>
    </Animated.View>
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
}: {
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
  /** The button is square, and never smaller than a comfortable thumb. */
  size: number;
  scale: number;
}) {
  const { t } = useTranslation();
  const { pressed, setPress, scale: pressScale } = usePressScale(turn);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: rejectX.value }, { scale: pressScale.value }],
  }));

  return (
    <Animated.View
      testID="btn-passa-box"
      style={[
        styles.actionBtn,
        { width: size, height: size, borderRadius: Radius.key * scale },
        pressStyle,
      ]}
    >
      <Pressable
        testID="btn-passa"
        onPress={onPress}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        disabled={!turn}
        style={[styles.actionBtnInner, { borderRadius: Radius.key * scale, overflow: "hidden" }]}
        accessibilityLabel={a11yLabel}
        {...a11yShortcuts(KEY_SHORTCUTS.pass)}
        // Operable on the viewer's turn even when leading: the press is answered with the
        // shake and the reason, which the name carries.
        {...a11yState({ role: "button", disabled: !turn })}
      >
        {canPass ? (
          // The ring borders this surface, not the key: a border on the key takes the label's room, which PASSA needs at the font cap (tests/e2e/a11yOverlays.spec.ts).
          <View
            testID="btn-passa-surface"
            pointerEvents="none"
            style={[styles.passBtnSurface, { borderRadius: Radius.key * scale }, onlyMove && styles.passBtnOnlyMove]}
          >
            <LinearGradient
              colors={pressed ? PASS_GRADIENT_PRESSED : PASS_GRADIENT}
              locations={PASS_GRADIENT_LOCATIONS}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={styles.btnTopHighlight} />
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, styles.btnFlash, flashStyle]}
            />
          </View>
        ) : (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.btnDimFace]} />
        )}
        <View style={styles.actionBtnFace}>
          <TableText
            {...a11yHidden()}
            style={[
              styles.actionBtnLabel,
              canPass ? styles.passBtnLabel : styles.btnDimLabel,
              { fontSize: tableFontSize(BTN_LABEL_FS, scale), letterSpacing: keyLabelTracking(BTN_TRACKING * scale, PixelRatio.getFontScale()) },
            ]}
          >
            {t("gameTable.passLabel")}
          </TableText>
        </View>
      </Pressable>
    </Animated.View>
  );
}

// ─── The keys' countdown ─────────────────────────────────────────────────────
//
// A rounded square traced clockwise from twelve o'clock as nine pieces, the part already run
// taken off each one by a transform: a bar shrinks toward its far end, a corner turns out of its
// quadrant's clip. Transforms and opacity composite; an animated stroke re-rasterises every frame.

const KEY_RING_GAP = 3;
const KEY_RING_STROKE = 2;
/** The path the ring runs along, faint under it, so what has run reads as spent rather than as a broken outline. */
const KEY_RING_TRACK_ALPHA = 0.22;

type RingPiece =
  | { kind: "bar"; at: number; len: number; axis: "x" | "y"; dir: 1 | -1; box: { left: number; top: number; width: number; height: number } }
  | { kind: "corner"; at: number; len: number; quadrant: 0 | 1 | 2 | 3 };

function ringPieces(box: number, r: number, stroke: number): { pieces: RingPiece[]; perimeter: number } {
  const s = box - 2 * r;
  const arc = (Math.PI * (r - stroke / 2)) / 2;
  const h = (left: number, top: number, width: number) => ({ left, top, width, height: stroke });
  const v = (left: number, top: number, height: number) => ({ left, top, width: stroke, height });
  const shapes: (Omit<Extract<RingPiece, { kind: "bar" }>, "at"> | Omit<Extract<RingPiece, { kind: "corner" }>, "at">)[] = [
    { kind: "bar", len: s / 2, axis: "x", dir: 1, box: h(box / 2, 0, s / 2) },
    { kind: "corner", len: arc, quadrant: 0 },
    { kind: "bar", len: s, axis: "y", dir: 1, box: v(box - stroke, r, s) },
    { kind: "corner", len: arc, quadrant: 1 },
    { kind: "bar", len: s, axis: "x", dir: -1, box: h(r, box - stroke, s) },
    { kind: "corner", len: arc, quadrant: 2 },
    { kind: "bar", len: s, axis: "y", dir: -1, box: v(0, r, s) },
    { kind: "corner", len: arc, quadrant: 3 },
    { kind: "bar", len: s / 2, axis: "x", dir: 1, box: h(r, 0, s / 2) },
  ];
  let at = 0;
  const pieces = shapes.map((p) => {
    const piece = { ...p, at } as RingPiece;
    at += p.len;
    return piece;
  });
  return { pieces, perimeter: at };
}

function RingBar({ piece, left, perimeter, color }: { piece: Extract<RingPiece, { kind: "bar" }>; left: SharedValue<number>; perimeter: number; color: string }) {
  const style = useAnimatedStyle(() => {
    const run = (1 - Math.min(left.value, 1)) * perimeter;
    const f = Math.min(Math.max((piece.at + piece.len - run) / piece.len, 0), 1);
    const shift = (piece.dir * (1 - f) * piece.len) / 2;
    return piece.axis === "x"
      ? { transform: [{ translateX: shift }, { scaleX: f }] }
      : { transform: [{ translateY: shift }, { scaleY: f }] };
  });
  return <Animated.View testID="key-clock-bar" style={[styles.ringBar, { backgroundColor: color }, piece.box, style]} />;
}

function RingCorner({ piece, left, perimeter, r, box, stroke, color }: { piece: Extract<RingPiece, { kind: "corner" }>; left: SharedValue<number>; perimeter: number; r: number; box: number; stroke: number; color: string }) {
  const style = useAnimatedStyle(() => {
    const run = (1 - Math.min(left.value, 1)) * perimeter;
    const f = Math.min(Math.max((piece.at + piece.len - run) / piece.len, 0), 1);
    return { transform: [{ rotate: `${(1 - f) * 90}deg` }] };
  });
  const q = piece.quadrant;
  const clip = { left: q === 0 || q === 1 ? box - r : 0, top: q === 1 || q === 2 ? box - r : 0 };
  const centre = { x: q === 0 || q === 1 ? 0 : r, y: q === 0 || q === 3 ? r : 0 };
  const rc = r - stroke / 2;
  const from = ((q - 1) * Math.PI) / 2;
  const to = from + Math.PI / 2;
  const d = `M ${r + rc * Math.cos(from)} ${r + rc * Math.sin(from)} A ${rc} ${rc} 0 0 1 ${r + rc * Math.cos(to)} ${r + rc * Math.sin(to)}`;
  return (
    <View style={[styles.ringClip, { ...clip, width: r, height: r }]}>
      <Animated.View style={[styles.ringTurn, { left: centre.x - r, top: centre.y - r, width: 2 * r, height: 2 * r }, style]}>
        <Svg width={2 * r} height={2 * r}>
          <Path d={d} stroke={color} strokeWidth={stroke} fill="none" />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** The viewer's own deadline in its urgent window, round one key: `left` is `useKeyClock`'s. */
export function KeyClockRing({ left, ember, size, scale }: { left: SharedValue<number>; ember: boolean; size: number; scale: number }) {
  const color = ember ? Colors.ember : Colors.goldLit;
  const gap = KEY_RING_GAP * scale;
  const stroke = KEY_RING_STROKE * scale;
  const box = size + 2 * gap;
  const r = Radius.key * scale + gap;
  const { pieces, perimeter } = ringPieces(box, r, stroke);
  const shown = useAnimatedStyle(() => ({ opacity: left.value <= 1 ? 1 : 0 }));
  return (
    <Animated.View
      testID="key-clock"
      pointerEvents="none"
      {...a11yHidden()}
      style={[styles.ring, { top: -gap, left: -gap, width: box, height: box }, shown]}
    >
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: stroke, borderColor: withAlpha(color, KEY_RING_TRACK_ALPHA) }]} />
      {pieces.map((piece) =>
        piece.kind === "bar" ? (
          <RingBar key={piece.at} piece={piece} left={left} perimeter={perimeter} color={color} />
        ) : (
          <RingCorner key={piece.at} piece={piece} left={left} perimeter={perimeter} r={r} box={box} stroke={stroke} color={color} />
        )
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: { position: "absolute", zIndex: Layer.table },
  ringBar: { position: "absolute", borderRadius: KEY_RING_STROKE },
  ringClip: { position: "absolute", overflow: "hidden" },
  ringTurn: { position: "absolute" },
  // overflow stays visible here — the seated shadow lives on this view, and a
  // native shadow is clipped by its own view's bounds. Corner-clipping the
  // gradient happens one level in, on the face.
  actionBtn: { ...Shadow.dark },
  passBtnSurface: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden", borderTopWidth: 1, borderBottomWidth: 5, borderTopColor: 'rgba(255,255,255,0.35)', borderBottomColor: '#5E0812' },
  passBtnOnlyMove: { borderWidth: 2, borderColor: Colors.goldStrong },
  // Off the viewer's turn a key is dark rather than a faded version of its lit
  // self: muted ink on an opaque surface, the pair held to 3:1 by
  // tests/native/tableTextContrast.test.tsx, with no gradient behind it to fight.
  // The surface, not an edge, keeps it a key on the black beside the felt: a
  // rounded hairline there lands on the screen's bottom edge and renders
  // differently per pixel density.
  btnDimFace: { backgroundColor: '#1B1E24', borderTopWidth: 1, borderBottomWidth: 5, borderTopColor: 'rgba(255,255,255,0.12)', borderBottomColor: '#0C0E11' },
  btnDimLabel: { color: Colors.textMuted },
  actionBtnInner: { flex: 1 },
  actionBtnFace: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xxs,
    overflow: "hidden",
  },
  // Tracking is `.16em` in the prototype, so it rides the font size and every
  // caller sets it beside `fontSize`.
  actionBtnLabel: Type.key,
  btnTopHighlight: TopEdgeLight,
  // Sits behind the label, never over it: a wash on top of text would eat the
  // very contrast the flash is meant to draw attention to.
  btnFlash: { backgroundColor: Highlight.clear },
  passBtnLabel: { color: Garnet.label },

  // The armed bloom, as a childless sibling behind the button: the glow is
  // fixed and only this view's opacity is animated. The button's own gradient
  // covers it exactly, so only the spill is ever seen.
  playBtnGlow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.gold,
    zIndex: Layer.felt,
  },
  // The one lit object on the table, and only on the player's own turn.
  playBtnFace: { borderTopWidth: 1, borderBottomWidth: 5, borderTopColor: 'rgba(255,255,255,0.55)', borderBottomColor: '#B98600' },
  // Over the glow, which fills this button and paints.
  playBtnFront: { zIndex: Layer.table },
  // Colors.bg, not bgCard: the pressed gradient's darkest stop (goldDim)
  // fails body-text contrast against bgCard (tests/ui-rules/contrast.test.ts) —
  // MenuButton's own primary label already uses bg for the identical
  // gold-on-gold pairing.
  playBtnLabel: { color: Colors.bg },
  playBtnSub: {
    fontFamily: Font.rajdhaniSemiBold,
    color: Colors.bg,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  // A tap here would be refused: the key keeps its gold in the ink and a hairline, and gives up the
  // lit face and the glow that say a play is ready.
  softFace: { },
  softWash: { backgroundColor: Colors.goldMuted },
  softWashPressed: { backgroundColor: Colors.goldSoft },
  softLabel: { color: Colors.goldLight },
  retryLabel: { textAlign: "center", paddingHorizontal: Spacing.xs },
});
