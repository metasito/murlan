import React, { type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { CardGloss } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";
import { bandBox, foilGlint } from "./cardGloss";
import { GLINT_STEPS, stepOpacity } from "./glintSteps";
import { GLINT_ART, type GlossProps } from "./LampGloss";
import { useGlossLight, useCardTable, type CardTable, type OwnedRects } from "./useCardRects";

/**
 * A back's foil glint from its baked sprite (`GLINT_ART`): the sprite is the glint already screened over the back
 * through its foil, so drawn plainly at an opacity it is that blend, with no mask view and no blend mode. A back
 * in a fan has its glint drawn by the fan (`FanGlossSlot`).
 */
export function FoilGlint({ backKey, ...props }: GlossProps & { backKey: CardBackId }) {
  const table = useCardTable();
  if (!table || !props.rectKey || !props.rects || props.tracked) return null;
  return (
    <View testID="card-foil-glint" pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
      <Glint table={table} rectKey={props.rectKey} rects={props.rects} width={props.width} height={props.height} art={GLINT_ART[backKey]()} />
    </View>
  );
}

function Glint({ table, rectKey, rects, width, height, art }: { table: CardTable; rectKey: string; rects: OwnedRects; width: number; height: number; art: number }) {
  const light = useGlossLight(table, rectKey);
  const s = table.felt.s;
  const band = bandBox(width, height, CardGloss.foil.width);
  const bandW = band.w;

  const glint = useDerivedValue(() => {
    const rect = rects.value[rectKey];
    return rect ? foilGlint(rect.x, rect.y, rect.rot, width / s, height / s, light.value) : null;
  });
  const inkStyle = useAnimatedStyle(() => ({ opacity: glint.value?.edge ?? 0 }));
  const bandStyle = useAnimatedStyle(() => {
    const g = glint.value;
    if (!g) return { transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0rad" }] };
    return { transform: [{ translateX: g.band.x * s }, { translateY: g.band.y * s }, { rotate: `${g.ang}rad` }] };
  });
  // The inverse of the band's pose, about the same centre: the sprite inside it stays on the card.
  const spriteStyle = useAnimatedStyle(() => {
    const g = glint.value;
    if (!g) return { transform: [{ rotate: "0rad" }, { translateX: 0 }, { translateY: 0 }] };
    return { transform: [{ rotate: `${-g.ang}rad` }, { translateX: -g.band.x * s }, { translateY: -g.band.y * s }] };
  });

  return (
    <>
      <Animated.Image testID="card-foil-ink" source={art} resizeMode="stretch" style={[StyleSheet.absoluteFill, { width, height }, inkStyle]} />
      <Animated.View testID="card-foil-band" pointerEvents="none" style={[StyleSheet.absoluteFill, bandStyle]}>
        {Array.from({ length: GLINT_STEPS }, (_, k) => {
          const bandH = (band.h * (GLINT_STEPS - k)) / GLINT_STEPS;
          return (
            <Step key={k} k={k} glint={glint} style={[styles.band, { left: (width - bandW) / 2, top: (height - bandH) / 2, width: bandW, height: bandH }]}>
              <Animated.Image source={art} resizeMode="stretch" style={[styles.layer, { left: (bandW - width) / 2, top: (bandH - height) / 2, width, height }, spriteStyle]} />
            </Step>
          );
        })}
      </Animated.View>
    </>
  );
}

function Step({ k, glint, style, children }: { k: number; glint: SharedValue<ReturnType<typeof foilGlint> | null>; style: StyleProp<ViewStyle>; children: ReactNode }) {
  const fade = useAnimatedStyle(() => {
    const g = glint.value;
    return { opacity: g ? stepOpacity((g.peak - g.edge) / (1 - g.edge), k) : 0 };
  });
  return (
    <Animated.View testID="card-foil-step" pointerEvents="none" style={[style, fade]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute" },
  band: { position: "absolute", overflow: "hidden" },
});
