import React from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Asset } from "expo-asset";
import { CardBacks, CardGloss, withAlpha } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";
import { bandBox, foilGlint, foilGlintColor, type GlossLight } from "./cardGloss";
import { FOIL_ART, type GlossProps } from "./LampGloss";
import { useGlossLight, useCardTable, type CardTable, type OwnedRects } from "./useCardRects";

/** A back's foil glint: the lamp's band over the back's foil ink alone. */
export function FoilGlint({ backKey, ...props }: GlossProps & { backKey: CardBackId }) {
  const table = useCardTable();
  if (!table || !props.rectKey || !props.rects) return null;
  return (
    <View testID="card-foil-glint" pointerEvents="none" style={[StyleSheet.absoluteFill, cssMask(FOIL_ART[backKey]())]} {...a11yHidden()}>
      <Glint table={table} rectKey={props.rectKey} rects={props.rects} width={props.width} height={props.height} at={table.tracks && props.tracked ? table.tracks.rest : undefined} color={foilGlintColor(CardBacks[backKey].ink)} />
    </View>
  );
}

/** `at`: where the lamp rests, for a back whose gloss the fan draws as one: its glint then stands still. */
function Glint({ table, rectKey, rects, width, height, color, at }: Omit<GlossProps, "rectKey" | "rects"> & { table: CardTable; rectKey: string; rects: OwnedRects; color: string; at?: SharedValue<GlossLight> }) {
  const { felt } = table;
  const lit = useGlossLight(table, rectKey);
  const light = at ?? lit;
  const s = felt.s;
  const { w: bandW, h: bandH } = bandBox(width, height, CardGloss.foil.width);

  const glint = useDerivedValue(() => {
    const rect = rects.value[rectKey];
    return rect ? foilGlint(rect.x, rect.y, rect.rot, width / s, height / s, light.value) : null;
  });
  const inkStyle = useAnimatedStyle(() => ({ opacity: glint.value?.edge ?? 0 }));
  const bandStyle = useAnimatedStyle(() => {
    const g = glint.value;
    if (!g) return { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0rad" }] };
    return {
      opacity: (g.peak - g.edge) / (1 - g.edge),
      transform: [{ translateX: g.band.x * s }, { translateY: g.band.y * s }, { rotate: `${g.ang}rad` }],
    };
  });

  return (
    <>
      <Animated.View testID="card-foil-ink" pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }, inkStyle]} />
      <Animated.View testID="card-foil-band" pointerEvents="none" style={[styles.layer, { left: (width - bandW) / 2, top: (height - bandH) / 2, width: bandW, height: bandH }, bandStyle]}>
        <LinearGradient colors={[withAlpha(color, 0), color, withAlpha(color, 0)]} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </>
  );
}

/** The back's foil art as a CSS mask, the glint screened through it: react-native-masked-view's web build masks nothing. */
function cssMask(art: number): ViewStyle {
  const image = `url(${Asset.fromModule(art).uri})`;
  return { maskImage: image, maskSize: "100% 100%", maskRepeat: "no-repeat", mixBlendMode: "screen" } as ViewStyle;
}

const styles = StyleSheet.create({ layer: { position: "absolute" } });
