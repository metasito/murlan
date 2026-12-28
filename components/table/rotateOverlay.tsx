// The portrait cover on the game table. Not a Modal: a presented modal held back
// the very layout that would have lifted it (#1378). The table veils itself behind
// the cover, and on iOS the cover hides its siblings from VoiceOver.

import { useLayoutEffect, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, withTiming, type CSSAnimationKeyframes } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CardView } from "@/components/CardView";
import { MenuButton } from "@/components/MenuButton";
import { Wordmark } from "@/components/Wordmark";
import { tableScale } from "@/components/cardFaceModel";
import { keyScale } from "@/components/seatLayout";
import { useCloth } from "./cloth";
import { MiniTable } from "./miniTable";
import { TableText } from "./TableText";
import { portraitOverlayStyles } from "./chrome";
import { ROTATE_SETTLED, ROTATE_UPRIGHT, rotateGlyphAngle } from "./rotateGlyph";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { gainsFromHomeScreen, landscapeHelp, turnToLandscape, useOrientedWindow, type LandscapeHelp } from "@/lib/device/orientation";
import type { Card } from "@/lib/game/gameEngine";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { SINE_EASE, useAmbient, useOwnedValue } from "@/lib/motion";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { FontSize, Motion, motionMs, Radius, Spacing, TableLook } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

const BODY_LEADING = 1.45;
const PHONE = { w: 184, h: 92, bezel: 5 };
/** Of the window's width, for the device turning and for the logo over it, and their most in points; of its height, for the device under a browser's bars; and of what is left over them and under them, how much stands over. */
const DEVICE = { share: 0.72, tall: 0.36, most: 420 };
const LOGO = { share: 0.5, most: 300 };
const OVER = 0.4;
/** Window heights, in points, between which the logo and the device grow from nothing to full size over the Home Screen line. */
const HINT_ROOM = { none: 130, full: 700 };
const TITLE = 26;
const CARD_SCALE = 0.44;
const HAND: Card[] = [
  { id: "9_spades", rank: "9", suit: "spades", isJoker: false },
  { id: "J_diamonds", rank: "J", suit: "diamonds", isJoker: false },
  { id: "K_clubs", rank: "K", suit: "clubs", isJoker: false },
  { id: "A_hearts", rank: "A", suit: "hearts", isJoker: false },
  { id: "2_spades", rank: "2", suit: "spades", isJoker: false },
];
const FAN_STEP = 25;
const FAN_TILT = 7;
const FAN_SAG = 2.5;

const HOLD_UPRIGHT = Motion.duration.reveal;
const TURN_MS = Motion.duration.reveal;
const FAN_MS = Motion.duration.travel;
/** Long enough to read as an instruction rather than as a spinner. */
const HOLD_SETTLED = 2 * Motion.duration.dwell;
const LANDED = HOLD_UPRIGHT + TURN_MS;
const GATHER = LANDED + FAN_MS + HOLD_SETTLED;
const PERIOD = GATHER + FAN_MS + TURN_MS;

/** A pose held, moved out of and back into, each at its moment of the loop. */
const outAndBack = (from: ViewStyle, to: ViewStyle, [leaves, arrives, returns, home]: readonly [number, number, number, number]): CSSAnimationKeyframes => {
  const at = (ms: number) => `${(100 * ms) / PERIOD}%`;
  const eased = (style: ViewStyle) => ({ ...style, animationTimingFunction: SINE_EASE });
  return { "0%": eased(from), [at(leaves)]: eased(from), [at(arrives)]: eased(to), [at(returns)]: eased(to), [at(home)]: from, "100%": from };
};

const turned = (turn: number): ViewStyle => ({ transform: [{ rotate: `${rotateGlyphAngle(turn)}deg` }] });
const LYING = turned(ROTATE_SETTLED);
const TURNING = outAndBack(turned(ROTATE_UPRIGHT), LYING, [HOLD_UPRIGHT, LANDED, GATHER + FAN_MS, PERIOD]);

const cardPose = (offset: number): ViewStyle => ({
  transform: [{ translateX: offset * FAN_STEP }, { translateY: offset * offset * FAN_SAG }, { rotate: `${offset * FAN_TILT}deg` }],
});
const FAN = HAND.map((card, i) => {
  const spread = cardPose(i - (HAND.length - 1) / 2);
  return { card, spread, keyframes: outAndBack(cardPose(0), spread, [LANDED, LANDED + FAN_MS, GATHER, GATHER + FAN_MS]) };
});

function FannedCard({ card, spread, keyframes, moving }: (typeof FAN)[number] & { moving: boolean }) {
  const motion = useAmbient(moving ? { keyframes, duration: PERIOD } : null);
  return (
    <Animated.View style={[styles.card, spread, motion]}>
      <CardView card={card} scale={CARD_SCALE} decorative />
    </Animated.View>
  );
}

/** The table in the player's hand, turning the way they are asked to turn it; lying still for a window, which nobody turns. */
function TurningTable({ turns, unit }: { turns: boolean; unit: number }) {
  const cloth = useCloth();
  const turning = useAmbient(turns ? { keyframes: TURNING, duration: PERIOD } : null);
  return (
    <View style={{ width: PHONE.w * unit, height: PHONE.w * unit, alignItems: "center", justifyContent: "center" }}>
      <View style={{ transform: [...evenly(unit)] }}>
        <Animated.View style={[styles.phone, LYING, turning]}>
          <MiniTable cloth={cloth} style={styles.felt}>
            {FAN.map((held) => (
              <FannedCard key={held.card.id} {...held} moving={turns} />
            ))}
          </MiniTable>
        </Animated.View>
      </View>
    </View>
  );
}

const WORDS: Record<LandscapeHelp, { title: TranslationKey; body: TranslationKey }> = {
  wait: { title: "gameTable.rotateTitle", body: "gameTable.rotateBody" },
  turn: { title: "gameTable.rotateTitle", body: "gameTable.rotateBody" },
  unlock: { title: "gameTable.rotateTitle", body: "gameTable.rotateUnlockBody" },
  widen: { title: "gameTable.widenTitle", body: "gameTable.rotateBody" },
};

function RotatePrompt({ up }: { up: boolean }) {
  const { t } = useTranslation();
  const { width, height } = useOrientedWindow();
  const reduceMotion = usePrefersReducedMotion();
  const [help, setHelp] = useState(landscapeHelp);
  const k = Math.max(1, keyScale(tableScale({ width, height })));
  const title = t(WORDS[help].title);
  const body = t(WORDS[help].body);
  const [homeScreen] = useState(gainsFromHomeScreen);
  const hint = help === "unlock" && homeScreen ? t("gameTable.addToHomeScreen") : null;
  const fit = hint ? Math.min(1, (height - HINT_ROOM.none) / (HINT_ROOM.full - HINT_ROOM.none)) : 1;
  const unit = (fit * Math.min(DEVICE.most, width * DEVICE.share, height * DEVICE.tall)) / PHONE.w;
  const said = [portraitOverlayStyles.sub, { fontSize: FontSize.md * k, lineHeight: FontSize.md * k * BODY_LEADING }];

  return (
    // The native apps turn themselves: the words wait out that turn, so entering a table shows a beat of felt and no order to do it.
    <Animated.View
      entering={FadeIn.duration(motionMs("shift", reduceMotion)).delay(help === "wait" ? Motion.duration.reveal : 0).reduceMotion(ReduceMotion.Never)}
      style={[portraitOverlayStyles.card, styles.whole]}
    >
      <View style={{ flexGrow: OVER }} />
      <View style={{ alignItems: "center", gap: Spacing.lg * k, marginBottom: Spacing.xl * k }} {...a11yHidden()}>
        <Wordmark width={fit * Math.min(LOGO.most, width * LOGO.share)} />
        <TurningTable turns={help !== "widen"} unit={unit} />
      </View>
      {/* What is said takes none of the height from what stands over it: the logo and the device keep their place in every state. */}
      <View style={[styles.told, hint && styles.toldMore]}>
      <View style={{ alignItems: "center", gap: Spacing.sm * k }} {...(up ? a11yGroup([`${title}. ${body}`, hint].filter(Boolean).join(" ")) : a11yHidden())}>
        <TableText style={[portraitOverlayStyles.title, { fontSize: TITLE * k }]} {...a11yHidden()}>
          {title}
        </TableText>
        {help === "unlock" && (
          <TableText style={said} {...a11yHidden()}>
            {body}
          </TableText>
        )}
        {hint && (
          <TableText style={[said, { marginTop: Spacing.md * k }]} {...a11yHidden()}>
            {hint}
          </TableText>
        )}
      </View>
      {help === "turn" && (
        <MenuButton
          testID="turn-screen"
          label={t("gameTable.turnScreen")}
          fullWidth={false}
          onPress={() => {
            void turnToLandscape().then((turnedIt) => {
              if (!turnedIt) setHelp("unlock");
            });
          }}
        />
      )}
      </View>
    </Animated.View>
  );
}

/** Covers the table while `up`, and clears off it in one fade once the window has turned. */
export function RotateOverlay({ up }: { up: boolean }) {
  const [drawn, setDrawn] = useState(up);
  if (up && !drawn) setDrawn(true);
  const cover = useOwnedValue(1);
  const duration = motionMs("travel", usePrefersReducedMotion());

  useLayoutEffect(() => {
    const cleared = (finished?: boolean) => {
      "worklet";
      if (finished) scheduleOnRN(setDrawn, false);
    };
    cover.set(up ? 1 : withTiming(0, { duration, reduceMotion: ReduceMotion.Never }, cleared));
  }, [up, cover, duration]);
  const fading = useAnimatedStyle(() => ({ opacity: cover.value }));

  if (!drawn) return null;
  return (
    <Animated.View testID={up ? "rotate-overlay" : undefined} style={[portraitOverlayStyles.overlay, { pointerEvents: up ? "auto" : "none" }, fading]} accessibilityViewIsModal={up}>
      <RoomBackdrop />
      <RotatePrompt up={up} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1, gap: 0 },
  told: { flexGrow: 1 - OVER, flexBasis: 0, alignItems: "center", gap: Spacing.xl },
  toldMore: { flexBasis: "auto" },
  phone: {
    width: PHONE.w,
    height: PHONE.h,
    padding: PHONE.bezel,
    borderRadius: Radius.lg,
    borderWidth: 2,
    borderColor: TableLook.medal.edge,
    backgroundColor: TableLook.ink,
  },
  felt: { flex: 1, borderRadius: Radius.md },
  card: { position: "absolute" },
});
