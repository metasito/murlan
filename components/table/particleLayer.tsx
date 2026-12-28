// The native effects layer: one Skia <Atlas>, stepped on the UI
// thread in one frame callback that is released while nothing flies. The web's is `particleLayer.web.tsx`.
import { useCallback, useImperativeHandle, useState } from "react";
import { StyleSheet } from "react-native";
import {
  Atlas,
  Canvas,
  FilterMode,
  Group,
  MipmapMode,
  Path,
  SweepGradient,
  useColorBuffer,
  useImage,
  useRectBuffer,
  useRSXformBuffer,
} from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { evenly } from "@/lib/evenly";
import { useDuring } from "@/lib/motion";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { isBombTier } from "@/components/impact";
import { burstIdle, createBurstScene, landInto, lightInto, stepBurst, throwInto, type BurstScene } from "./burstScene";
import { landedOf, rolledOf, useRoll, type EffectsProps } from "./effects";
import { PARTICLE_BUDGET } from "./particles";
import { D, DRAW_STRIDE } from "./particleSprites";
import { KNOT_TURNS, KNOTS, RIM_MIDDLE, RIM_PATH, RIM_STROKES } from "./rimBand";
import { RIM_ART } from "./clothRect";
import { PIECES_ART } from "./tableArt";
import { useLandingReaction } from "./useLandingReaction";

const DARK: number[][] = Array.from({ length: KNOTS }, () => [1, 1, 1, 0]);
/** The pieces are drawn at under half their size on the sheet, and shrink to nothing. */
const SMALL = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

function stepper(scene: SharedValue<BurstScene>) {
  return (frame: FrameInfo): boolean => {
    "worklet";
    const v = scene.value;
    stepBurst(v, frame.timeSincePreviousFrame ?? 0);
    scene.modify(undefined, true);
    return !burstIdle(v);
  };
}

export function ParticleLayer({ ref, scale, rim, dust, landing, falling }: EffectsProps) {
  const sheet = useImage(PIECES_ART());
  const [initial] = useState(createBurstScene);
  const scene = useSharedValue(initial);
  const reduced = usePrefersReducedMotion();
  const gentle = useReduceFlashes();
  // The compiler drops a `useCallback` around a worklet.
  const [onFrame] = useState(() => stepper(scene));
  const wake = useDuring(onFrame);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduced || l.catchUp) return;
    const landed = landedOf(l, scale, gentle ? null : rim);
    scene.modify((v) => {
      "worklet";
      landInto(v, landed, dust, scale, Math.random);
      return v;
    }, true);
    wake();
    if (isBombTier(l.tier)) scheduleOnRN(traceOnset, "moment", "bombFx");
  });

  useRoll(falling, (f) => {
    "worklet";
    if (reduced || gentle) return;
    const rolled = rolledOf(f, rim);
    scene.modify((v) => {
      "worklet";
      lightInto(v, rolled, f.rollMs);
      return v;
    }, true);
    wake();
  });

  useTraceSource("live", useCallback(() => scene.value.s.live, [scene]));
  useTraceSource("dropped", useCallback(() => scene.value.s.dropped, [scene]));

  useImperativeHandle(ref, () => ({
    emit(spawns) {
      if (reduced) return;
      scene.modify((v) => {
        "worklet";
        throwInto(v, spawns);
        return v;
      }, true);
      wake();
    },
    cue(tier, from) {
      if (reduced || gentle) return;
      scene.modify((v) => {
        "worklet";
        lightInto(v, { tier, from, rim, grade: { height: 0, suit: null } });
        return v;
      }, true);
      wake();
    },
  }), [scene, reduced, gentle, rim, wake]);

  const sprites = useRectBuffer(PARTICLE_BUDGET, (r, i) => {
    "worklet";
    const { s, d } = scene.value;
    const o = i * DRAW_STRIDE;
    if (i < s.live) r.setXYWH(d[o + D.x], d[o + D.y], d[o + D.w], d[o + D.h]);
    else r.setXYWH(0, 0, 0, 0);
  });
  const transforms = useRSXformBuffer(PARTICLE_BUDGET, (t, i) => {
    "worklet";
    const { s, d } = scene.value;
    if (i >= s.live) return;
    const o = i * DRAW_STRIDE;
    t.set(d[o + D.scos], d[o + D.ssin], d[o + D.tx], d[o + D.ty]);
  });
  const colors = useColorBuffer(PARTICLE_BUDGET, (c, i) => {
    "worklet";
    const { s, d } = scene.value;
    const o = i * DRAW_STRIDE;
    c[0] = d[o + D.r];
    c[1] = d[o + D.g];
    c[2] = d[o + D.b];
    c[3] = i < s.live ? d[o + D.a] : 0;
  });

  const along = useDerivedValue(() => {
    const { bands, rim: light } = scene.value;
    return bands.length === 0 ? DARK : DARK.map((_, i) => [light[4 * i], light[4 * i + 1], light[4 * i + 2], light[4 * i + 3]]);
  });
  const lit = useDerivedValue(() => (scene.value.bands.length ? 1 : 0));
  // Not `display`, nor unmounted: either makes the surface again, and a burst's first frame waits for it.
  const shown = useAnimatedStyle(() => ({ opacity: burstIdle(scene.value) ? 0 : 1 }));
  const unit = rim.w / RIM_ART.rimW;

  if (!sheet || reduced) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shown]}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none" testID="particles">
        <Group opacity={lit} transform={[{ translateX: rim.x }, { translateY: rim.y }, ...evenly(unit)]}>
          {RIM_STROKES.map(({ wide, light }) => (
            <Path key={wide} path={RIM_PATH} style="stroke" strokeWidth={wide} opacity={light}>
              <SweepGradient c={RIM_MIDDLE} start={180} end={540} colors={along} positions={KNOT_TURNS} />
            </Path>
          ))}
        </Group>
        <Atlas image={sheet} sprites={sprites} transforms={transforms} colors={colors} colorBlendMode="modulate" sampling={SMALL} />
      </Canvas>
    </Animated.View>
  );
}
