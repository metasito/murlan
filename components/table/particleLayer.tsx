// The app's effects layer: ready-made pictures as views of their own, which the system's own compositor moves. They are mounted once,
// when the opening table leaves a moment for it, and unseen at rest: a play mounts nothing. The web's is `particleLayer.web.tsx`: one
// canvas costs a page less than a hundred elements it restyles at every frame.
import { memo, startTransition, useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";
import { isRNRuntime } from "react-native-worklets";
import { whenIdle } from "@/lib/chunk";
import { evenly } from "@/lib/evenly";
import { SuitPieces } from "@/lib/tokens";
import type { Rect } from "@/components/tableLayout";
import type { BurstScene } from "./burstScene";
import type { EffectsProps } from "./effects";
import { FIRST_SUIT, keepNewest, P, SHAPES, STRIDE } from "./particles";
import { CELLS, D, DRAW_STRIDE, POOLS, SHEET } from "./particleSprites";
import { DARK, litAt, RIM_LIGHTS, rimLightsIn, type Lit } from "./rimLights";
import { DUST_ART, GRAINS_ART, PIECES_ART, RIM_LIGHT_ART } from "./tableArt";
import { useBurst } from "./useBurst";

/** The views for a won match's pieces, in place of `POOLS.pieces`. */
const RAIN = SuitPieces.thrown + SuitPieces.falling;

const WEB = Platform.OS === "web";
/** A new view's first look at a shared value from the JS thread stops the UI thread for it: a hundred would stop it a hundred times. */
const unread = (): boolean => {
  "worklet";
  return !WEB && isRNRuntime();
};

/** A cell's side as it is laid out, in points. */
const SIDE = 48;
/** One thing in the air: its middle, turn, size to `SIDE` and opacity, and its colour, or the face it shows on the sheet. */
interface Drawn { x: number; y: number; turn: number; scale: number; a: number; colour: string; faceX: number; faceY: number }
/** What flies, by the views it is drawn with, and the rim's lights; empty at rest. Each is written only while there is some of it, so that what a play does not throw costs it nothing. */
type Shown = Readonly<{ dust: SharedValue<Drawn[]>; grains: SharedValue<Drawn[]>; pieces: SharedValue<Drawn[]>; rim: SharedValue<Lit[]>; /** How many pieces there are views for. */ most: SharedValue<number> }>;

function drawnAt({ s, d }: BurstScene, i: number): Drawn {
  "worklet";
  const o = i * DRAW_STRIDE;
  const cell = CELLS[s.f[i * STRIDE + P.shape]];
  const [scos, ssin] = [d[o + D.scos], d[o + D.ssin]];
  return {
    x: d[o + D.tx] + scos * cell.cx - ssin * cell.cy,
    y: d[o + D.ty] + ssin * cell.cx + scos * cell.cy,
    turn: Math.atan2(ssin, scos),
    scale: (Math.sqrt(scos * scos + ssin * ssin) * cell.w) / SIDE,
    a: d[o + D.a],
    colour: `rgb(${Math.round(255 * d[o + D.r])},${Math.round(255 * d[o + D.g])},${Math.round(255 * d[o + D.b])})`,
    faceX: (-SIDE * d[o + D.x]) / cell.w,
    faceY: (-SIDE * cell.y) / cell.h,
  };
}

const DUST = SHAPES.indexOf("dust");
const GRAINS = SHAPES.indexOf("grains");

function showBurst(v: BurstScene, { dust, grains, pieces, rim, most }: Shown): void {
  "worklet";
  const of: { dust: Drawn[]; grains: Drawn[]; pieces: Drawn[] } = { dust: [], grains: [], pieces: [] };
  keepNewest(v.s, DUST, DUST, POOLS.dust);
  keepNewest(v.s, GRAINS, GRAINS, POOLS.grains);
  keepNewest(v.s, FIRST_SUIT, SHAPES.length, most.value);
  for (let i = 0; i < v.s.live; i++) {
    if (v.s.f[i * STRIDE + P.life] <= 0) continue;
    const shape = v.s.f[i * STRIDE + P.shape];
    (shape >= FIRST_SUIT ? of.pieces : shape === DUST ? of.dust : of.grains).push(drawnAt(v, i));
  }
  if (of.dust.length > 0 || dust.value.length > 0) dust.value = of.dust;
  if (of.grains.length > 0 || grains.value.length > 0) grains.value = of.grains;
  if (of.pieces.length > 0 || pieces.value.length > 0) pieces.value = of.pieces;
  if (v.bands.length > 0) rim.value = RIM_LIGHTS.map(({ s }) => litAt(v.rim, s));
  else if (rim.value.length > 0) rim.value = [];
}

const UNSEEN = { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0rad" }, ...evenly(1)] };
const flown = (p: Drawn | undefined) => {
  "worklet";
  return p ? { opacity: p.a, transform: [{ translateX: p.x - SIDE / 2 }, { translateY: p.y - SIDE / 2 }, { rotate: `${p.turn}rad` }, ...evenly(p.scale)] } : UNSEEN;
};

const Loose = memo(function Loose({ art, of, nth }: { art: () => number; of: SharedValue<Drawn[]>; nth: number }) {
  const flies = useAnimatedStyle(() => {
    const p = unread() ? undefined : of.value[nth];
    return { ...flown(p), tintColor: p ? p.colour : "#ffffff" };
  });
  return <Animated.Image source={art()} resizeMode="stretch" fadeDuration={0} style={[styles.piece, flies]} />;
});

const Piece = memo(function Piece({ of, nth }: { of: SharedValue<Drawn[]>; nth: number }) {
  const flies = useAnimatedStyle(() => flown(unread() ? undefined : of.value[nth]));
  const turns = useAnimatedStyle(() => {
    const p = unread() ? undefined : of.value[nth];
    return { transform: [{ translateX: p ? p.faceX : 0 }, { translateY: p ? p.faceY : 0 }] };
  });
  return (
    <Animated.View style={[styles.piece, styles.window, flies]}>
      <Animated.Image source={PIECES_ART()} resizeMode="stretch" fadeDuration={0} style={[styles.sheet, turns]} />
    </Animated.View>
  );
});

const RimLightView = memo(function RimLightView({ of, nth, at }: { of: SharedValue<Lit[]>; nth: number; at: ReturnType<typeof rimLightsIn>[number] }) {
  const lit = useAnimatedStyle(() => {
    const { light, colour } = (unread() ? undefined : of.value[nth]) ?? DARK;
    return { opacity: light, tintColor: colour };
  });
  const { art, x, y, w, h, turn, over } = at;
  return (
    <Animated.Image
      source={RIM_LIGHT_ART[art]()}
      resizeMode="stretch"
      fadeDuration={0}
      style={[styles.light, { width: w, height: h, transform: [{ translateX: x - w / 2 }, { translateY: y - h / 2 }, { rotate: `${turn}deg` }, { scaleX: over ? -1 : 1 }] }, lit]}
    />
  );
});

const many = (n: number, one: (nth: number) => React.ReactElement) => Array.from({ length: n }, (_, nth) => one(nth));

const Views = memo(function Views({ shown, rim, rains }: { shown: Shown; rim: Rect; rains: boolean }) {
  return (
    <View testID="particles" pointerEvents="none" style={StyleSheet.absoluteFill}>
      {rimLightsIn(rim).map((at, nth) => <RimLightView key={`rim-${nth}`} of={shown.rim} nth={nth} at={at} />)}
      {many(POOLS.dust, (nth) => <Loose key={`dust-${nth}`} art={DUST_ART} of={shown.dust} nth={nth} />)}
      {many(rains ? RAIN : POOLS.pieces, (nth) => <Piece key={`piece-${nth}`} of={shown.pieces} nth={nth} />)}
      {many(POOLS.grains, (nth) => <Loose key={`grains-${nth}`} art={GRAINS_ART} of={shown.grains} nth={nth} />)}
    </View>
  );
});

export function ParticleLayer({ room: _room, rains = false, ...props }: EffectsProps) {
  const dust = useSharedValue<Drawn[]>([]);
  const grains = useSharedValue<Drawn[]>([]);
  const pieces = useSharedValue<Drawn[]>([]);
  const rim = useSharedValue<Lit[]>([]);
  const most = useSharedValue<number>(POOLS.pieces);
  useEffect(() => most.set(rains ? RAIN : POOLS.pieces), [rains, most]);
  const [shown] = useState<Shown>(() => ({ dust, grains, pieces, rim, most }));
  const [draw] = useState(() => (v: BurstScene) => {
    "worklet";
    showBurst(v, shown);
  });
  useBurst(props, { draw });
  const [ready, setReady] = useState(false);
  useEffect(() => whenIdle(() => startTransition(() => setReady(true))), []);
  return ready ? <Views shown={shown} rim={props.rim} rains={rains} /> : null;
}

const styles = StyleSheet.create({
  piece: { position: "absolute", left: 0, top: 0, width: SIDE, height: SIDE },
  window: { overflow: "hidden" },
  sheet: { position: "absolute", left: 0, top: 0, width: (SHEET.width * SIDE) / CELLS[FIRST_SUIT].w, height: (SHEET.height * SIDE) / CELLS[FIRST_SUIT].h },
  light: { position: "absolute", left: 0, top: 0 },
});
