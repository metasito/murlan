import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { CardGloss, Layer, Scrim, withAlpha } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";
import { cardRadius } from "@/components/cardFaceModel";
import { bandBox, cardGloss, glossSpot } from "./cardGloss";
import { scopeOf, type CardScope } from "./cardRects";
import { levelShade } from "./feltShader";
import { useCardTable, type CardTable, type OwnedRects } from "./useCardRects";

export const GLOSS_SPOT_ART = () => require("../../assets/images/cards/gloss_spot.webp") as number;

const STREAK = [withAlpha(CardGloss.streak.color, 0), CardGloss.streak.color, withAlpha(CardGloss.streak.color, 0)] as const;

export type LitTable = CardTable & Pick<Required<CardTable>, "glossLight">;

export interface GlossProps {
  /** The card's key in its publisher's own rects (`useCardRect`); either missing draws nothing, as off the table. */
  rectKey: string | undefined;
  rects: OwnedRects | undefined;
  width: number;
  height: number;
}

/** The lamp's spot and streak on one card, read from its own rect and the lamp on the UI thread: the card never re-renders for it. */
export function LampGloss({ rectKey, rects, width, height }: GlossProps) {
  const table = useCardTable();
  if (!table?.glossLight || !rectKey || !rects) return null;
  return <Lit table={{ ...table, glossLight: table.glossLight }} rectKey={rectKey} rects={rects} width={width} height={height} />;
}

function Lit({ table, rectKey, rects, width, height }: GlossProps & { table: LitTable; rectKey: string; rects: OwnedRects }) {
  const { felt, glossLight: light } = table;
  const s = felt.s;
  const radius = CardGloss.spot.radius * s;
  const { w: bandW, h: bandH } = bandBox(width, height, CardGloss.streak.width);

  const spotStyle = useAnimatedStyle(() => {
    const rect = rects.value[rectKey];
    if (!rect) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
    const g = glossSpot(rect.x, rect.y, width / s, height / s, light.value);
    return { opacity: g.spotAlpha, transform: [{ translateX: g.spot.x * s }, { translateY: g.spot.y * s }] };
  });
  const streakStyle = useAnimatedStyle(() => {
    const rect = rects.value[rectKey];
    if (!rect) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0rad" }] };
    const g = cardGloss(rect.x, rect.y, width / s, height / s, light.value);
    return { opacity: g.a, transform: [{ translateX: g.band.x * s }, { translateY: g.band.y * s }, { rotate: `${g.ang}rad` }] };
  });

  return (
    <View testID="card-gloss" pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
      <Animated.Image
        testID="card-gloss-spot"
        source={GLOSS_SPOT_ART()}
        resizeMode="stretch"
        style={[styles.layer, { left: -radius, top: -radius, width: 2 * radius, height: 2 * radius }, spotStyle]}
      />
      <Animated.View testID="card-gloss-streak" pointerEvents="none" style={[styles.layer, { left: (width - bandW) / 2, top: (height - bandH) / 2, width: bandW, height: bandH }, streakStyle]}>
        <LinearGradient colors={STREAK} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

export const FOIL_ART: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../../assets/images/cards/foil_smeraldo.webp") as number,
  oro:        () => require("../../assets/images/cards/foil_oro.webp") as number,
  rubino:     () => require("../../assets/images/cards/foil_rubino.webp") as number,
  zaffiro:    () => require("../../assets/images/cards/foil_zaffiro.webp") as number,
  inchiostro: () => require("../../assets/images/cards/foil_inchiostro.webp") as number,
};

/** A back's foil glint baked as native draws it: the glint screened over the back's own art, through its foil (`scripts/bake-card-art.mjs`). */
export const GLINT_ART: Record<CardBackId, () => number> = {
  smeraldo:   () => require("../../assets/images/cards/glint_smeraldo.webp") as number,
  oro:        () => require("../../assets/images/cards/glint_oro.webp") as number,
  rubino:     () => require("../../assets/images/cards/glint_rubino.webp") as number,
  zaffiro:    () => require("../../assets/images/cards/glint_zaffiro.webp") as number,
  inchiostro: () => require("../../assets/images/cards/glint_inchiostro.webp") as number,
};

const LIT_SCOPES: readonly CardScope[] = ["hand", "pile"];

/** The lamp's level over a hand or pile card, a play still flying to the pile included; a deal or exchange flight (`deal`, `leg`) stays bright, as the mockup's `#fly` above its `#shade`. */
export function LevelShade({ rectKey, rects, width, height }: GlossProps) {
  const table = useCardTable();
  if (!table?.shadeLevel || !rectKey || !rects || !LIT_SCOPES.includes(scopeOf(rectKey))) return null;
  return <Shade level={table.shadeLevel} width={width} height={height} />;
}

function Shade({ level, width, height }: { level: SharedValue<number>; width: number; height: number }) {
  return <ShadeBox dim={useLevelShade(level)} width={width} height={height} />;
}

/** The lamp's level as black over a card: one style serves every card shaded alike. */
export function useLevelShade(level: SharedValue<number> | undefined) {
  return useAnimatedStyle(() => {
    const opacity = levelShade(level?.value ?? 1);
    return { opacity, display: opacity > 0 ? "flex" : "none" };
  });
}
export type ShadeStyle = ReturnType<typeof useLevelShade>;

export function ShadeBox({ dim, width, height }: { dim: ShadeStyle; width: number; height: number }) {
  return <Animated.View testID="card-level-shade" pointerEvents="none" style={[styles.shade, { width, height, borderRadius: cardRadius(width) }, dim]} {...a11yHidden()} />;
}

const styles = StyleSheet.create({
  layer: { position: "absolute" },
  shade: { position: "absolute", left: 0, top: 0, zIndex: Layer.levelShade, backgroundColor: Scrim.solid },
});
