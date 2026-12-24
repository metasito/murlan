import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { CardView } from "@/components/CardView";
import { CARD_BACK_H, CARD_BACK_W, CARD_H, CARD_W } from "@/components/cardFaceModel";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { TablePicture } from "@/components/table/tablePicture";
import { useSettings } from "@/context/SettingsContext";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { CardBackId, TableFeltId } from "@/lib/cosmetics";
import type { Card } from "@/lib/game/gameEngine";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, motionMs, Radius, Shadow } from "@/lib/theme";

/** The cloth is null where every way to play keeps its own. */
interface Look {
  back: CardBackId;
  cloth: TableFeltId | null;
}

const STAND_IN: Card = { id: "look", rank: "3", suit: "spades", isJoker: false };
const HAND: Card[] = (
  [
    ["5", "clubs"],
    ["8", "hearts"],
    ["10", "spades"],
    ["J", "diamonds"],
    ["Q", "clubs"],
    ["K", "hearts"],
    ["A", "spades"],
  ] as const
).map(([rank, suit]) => ({ id: `look_${rank}`, rank, suit, isJoker: false }));

/** Shares of the picture: the table's rim, the card in the middle, the one across's hand and one's own. */
const RIM = { x: 0.09, y: 0.13 };
const MIDDLE = { h: 0.36, y: 0.34 };
const ACROSS = { h: 0.2, y: 0.02, count: 5, step: 0.5, lean: 7, sag: 0.012 };
const OWN = { w: 0.125, step: 0.8, shown: 0.62 };
const PERSPECTIVE = 700;
const EDGE = 5;
/** The table's picture covers no more than this of its width. */
const TALLEST = 1.2;

function Cloths({ cloth, w, h }: { cloth: Look["cloth"]; w: number; h: number }) {
  const rim = { x: w * RIM.x, y: h * RIM.y, w: w * (1 - 2 * RIM.x), h };
  if (cloth) return <TablePicture rim={rim} cloth={cloth} />;
  const each = Object.values(CLOTH_OF_MODE);
  const share = w / each.length;
  return each.map((id, i) => (
    <View key={id} style={[styles.slice, { left: i * share, width: share }]}>
      <View style={{ position: "absolute", left: -i * share, width: w, height: h }}>
        <TablePicture rim={rim} cloth={id} />
      </View>
    </View>
  ));
}

function Scene({ look, w, h }: { look: Look; w: number; h: number }) {
  const scale = (h * ACROSS.h) / CARD_BACK_H(1);
  const card = CARD_BACK_W(scale);
  return (
    <>
      <Cloths cloth={look.cloth} w={w} h={h} />
      {Array.from({ length: ACROSS.count }, (_, i) => {
        const off = i - (ACROSS.count - 1) / 2;
        return (
          <View key={i} style={{ position: "absolute", left: w / 2 - card / 2 + off * card * ACROSS.step, top: h * (ACROSS.y + (off * off - 4) * -ACROSS.sag), transform: [{ rotate: `${-off * ACROSS.lean}deg` }] }}>
            <CardView card={STAND_IN} faceDown backId={look.back} scale={scale} decorative />
          </View>
        );
      })}
    </>
  );
}

/** The look as it becomes: the new cloth comes up over the old one while the card in the middle turns over to its new back. */
function Becoming({ look, was, w, h }: { look: Look; was: Look | null; w: number; h: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(was ? 0 : 1);
  useEffect(() => {
    at.set(withTiming(1, { duration: motionMs("travel", reduceMotion), reduceMotion: ReduceMotion.Never }));
  }, [at, reduceMotion]);
  const comes = useAnimatedStyle(() => ({ opacity: at.get() }));
  const turned = useAnimatedStyle(() => {
    const half = Math.max(0, 2 * at.get() - 1);
    return reduceMotion ? { opacity: at.get(), transform: [] } : { opacity: at.get() < 0.5 ? 0 : 1, transform: [{ perspective: PERSPECTIVE }, { rotateY: `${(half - 1) * 90}deg` }] };
  });
  const turning = useAnimatedStyle(() => ({ opacity: at.get() < 0.5 ? 1 : 0, transform: reduceMotion ? [] : [{ perspective: PERSPECTIVE }, { rotateY: `${Math.min(1, 2 * at.get()) * 90}deg` }] }));
  const scale = (h * MIDDLE.h) / CARD_BACK_H(1);
  const place = [styles.middle, { left: (w - CARD_BACK_W(scale)) / 2, top: h * MIDDLE.y }];
  return (
    <>
      {was && <Scene look={was} w={w} h={h} />}
      <Animated.View style={[StyleSheet.absoluteFill, comes]}>
        <Scene look={look} w={w} h={h} />
      </Animated.View>
      {was && (
        <Animated.View style={[place, turning]}>
          <CardView card={STAND_IN} faceDown backId={was.back} scale={scale} decorative />
        </Animated.View>
      )}
      <Animated.View style={[place, turned]}>
        <CardView card={STAND_IN} faceDown backId={look.back} scale={scale} decorative />
      </Animated.View>
    </>
  );
}

/** A small table laid with the cloth and the card back chosen. */
export function LookTable({ w, h: room }: { w: number; h: number }) {
  const h = Math.min(room, w * TALLEST);
  const { cardBack: back, cloth } = useSettings();
  const [shown, setShown] = useState<{ look: Look; was: Look | null; turns: number }>({ look: { back, cloth }, was: null, turns: 0 });
  if (shown.look.back !== back || shown.look.cloth !== cloth) setShown({ look: { back, cloth }, was: shown.look, turns: shown.turns + 1 });
  const inner = { w: w - 2 * EDGE, h: h - 2 * EDGE };
  const hand = (inner.w * OWN.w) / CARD_W(1);
  const span = CARD_W(hand) * (1 + (HAND.length - 1) * OWN.step);
  return (
    <View testID="look-table" style={[styles.box, { width: w, height: h }]} {...a11yHidden()}>
      <View style={[styles.inside, { width: inner.w, height: inner.h }]}>
        <Becoming key={shown.turns} look={shown.look} was={shown.was} {...inner} />
        {HAND.map((card, i) => (
          <View key={card.id} style={{ position: "absolute", left: (inner.w - span) / 2 + i * CARD_W(hand) * OWN.step, top: inner.h - CARD_H(hand) * OWN.shown }}>
            <CardView card={card} scale={hand} compact decorative />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: Radius.lg, backgroundColor: Enamel.ground, padding: EDGE, ...Shadow.raised },
  inside: { borderRadius: Radius.lg - EDGE, overflow: "hidden" },
  slice: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  middle: { position: "absolute" },
});
