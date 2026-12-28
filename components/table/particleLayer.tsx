// The app's effects layer: ready-made pictures as views of their own, which the system's own compositor moves. They are mounted as a
// play sets out and gone once the last of them is spent. The web's is `particleLayer.web.tsx`: one canvas costs a page less than a
// hundred elements it restyles at every frame.
import { memo, startTransition, useEffect, useRef, useState } from "react";
import { PixelRatio, Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { isRNRuntime } from "react-native-worklets";
import { useReduceFlashes, usePrefersReducedMotion } from "@/lib/accessibility";
import { evenly } from "@/lib/evenly";
import type { Rect } from "@/components/tableLayout";
import type { BurstScene } from "./burstScene";
import { RIM_ART } from "./clothRect";
import { landedOf, type EffectsProps } from "./effects";
import type { Flight } from "./pile";
import { landingSpawns, SHAPES, type ParticleSpawn } from "./particles";
import { CELLS, D, DRAW_STRIDE, liveByShape, SHEET } from "./particleSprites";
import { landedLights, type Lights } from "./rimBand";
import { litGaps, RIM_LIGHT, RIM_STEPS, rimLies, stepColours, stepLight, type RimStep, type RimSteps } from "./rimSteps";
import { PIECES_ART, RIM_LIGHT_ART, RIM_TURN_ART } from "./tableArt";
import { useBurst } from "./useBurst";

/** How many views stand ready for each of `SHAPES`, and for which of the gaps between the rim's knots, in which steps. */
interface Ready { shapes: readonly number[]; gaps: readonly boolean[]; steps: RimSteps }
const NOTHING: Ready = { shapes: SHAPES.map(() => 0), gaps: [], steps: "plain" };

const needsOf = (spawns: readonly ParticleSpawn[], lights: Lights | null): Ready => ({
  shapes: SHAPES.map((shape) => spawns.filter((p) => (p.shape ?? "soft") === shape).length),
  ...(lights ? litGaps(lights) : { gaps: NOTHING.gaps, steps: NOTHING.steps }),
});
/** The dust of three plays in a row: by then the first one's has settled. */
const MOST = 72;
/** What is flying may still be there when the next lands. */
const withMore = (was: Ready, more: Ready): Ready => ({ shapes: was.shapes.map((n, i) => Math.min(Math.max(n, MOST), n + more.shapes[i])), gaps: [...was.gaps, ...more.gaps.slice(was.gaps.length)].map((lit, i) => lit || !!more.gaps[i]), steps: more.steps === "mixed" ? "mixed" : was.steps });

/** A new view's first look at a shared value from the JS thread stops the UI thread for it: a hundred would stop it a hundred times. */
const unread = (): boolean => {
  "worklet";
  return Platform.OS !== "web" && isRNRuntime();
};

/** A cell's side as it is laid out, in points. */
const SIDE = 48;
const UNSEEN = { opacity: 0, transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "0rad" }, ...evenly(1)] };

interface Drawn { scene: SharedValue<BurstScene>; order: SharedValue<number[][]> }

const Piece = memo(function Piece({ shape, nth, tint, scene, order }: Drawn & { shape: number; nth: number; tint: string | undefined }) {
  const cell = CELLS[shape];
  const flies = useAnimatedStyle(() => {
    if (unread()) return UNSEEN;
    const i = order.value[shape][nth];
    if (i === undefined) return UNSEEN;
    const { d } = scene.value;
    const o = i * DRAW_STRIDE;
    const [scos, ssin] = [d[o + D.scos], d[o + D.ssin]];
    const x = d[o + D.tx] + scos * cell.cx - ssin * cell.cy;
    const y = d[o + D.ty] + ssin * cell.cx + scos * cell.cy;
    return {
      opacity: d[o + D.a],
      transform: [{ translateX: x - SIDE / 2 }, { translateY: y - SIDE / 2 }, { rotate: `${Math.atan2(ssin, scos)}rad` }, ...evenly((Math.sqrt(scos * scos + ssin * ssin) * cell.w) / SIDE)],
    };
  });
  const turns = useAnimatedStyle(() => {
    const i = unread() ? undefined : order.value[shape][nth];
    return { transform: [{ translateX: i === undefined ? 0 : (-SIDE * scene.value.d[i * DRAW_STRIDE + D.x]) / cell.w }] };
  });
  return (
    <Animated.View style={[styles.piece, flies]}>
      <Animated.Image source={PIECES_ART()} resizeMode="stretch" fadeDuration={0} style={[styles.sheet, { top: (-SIDE * cell.y) / cell.h, tintColor: tint }, turns]} />
    </Animated.View>
  );
});

const WINDOW = 20;
const WIDE = (WINDOW * (RIM_LIGHT.levels + 2 * RIM_LIGHT.spare)) / RIM_LIGHT.levels;

/** Leant back so little that nothing lies before anything else for it, and seen from so near that its sides point at the corner's middle. */
const LEAN = 1;
const round = (radius: number) => [{ perspective: radius * Math.tan((LEAN * Math.PI) / 180) }, { rotateX: `${-LEAN}deg` }];

/** The dust over the pieces, as it is thrown after them. */
const DRAWN_IN = SHAPES.map((_, shape) => shape).sort((a, b) => Number(SHAPES[a] === "soft") - Number(SHAPES[b] === "soft"));

interface Lies { x: number; y: number; turn: number; long: number; unit: number }

const RimStepView = memo(function RimStepView({ step, nth, x, y, turn, long, unit, scene, colours }: Lies & { step: RimStep; nth: number; scene: SharedValue<BurstScene>; colours: SharedValue<string | readonly string[]> }) {
  const runs = useAnimatedStyle(() => {
    const light = unread() ? null : stepLight(scene.value.rim, step);
    return light ? { opacity: 1, transform: [{ translateX: light.x * WINDOW }, { scaleX: light.wide }] } : { opacity: 0, transform: [{ translateX: 0 }, { scaleX: 1 }] };
  });
  const tinted = useAnimatedStyle(() => {
    const all = unread() ? "#ffffff" : colours.value;
    return { tintColor: typeof all === "string" ? all : all[nth] };
  });
  // Laid at the corner and put in its place by its transform: laid out there, each would be rounded to a pixel of its own and leave a gap.
  const lies = [{ translateX: x - WINDOW / 2 }, { translateY: y - RIM_LIGHT.thick / 2 }, { rotate: `${turn}deg` }];
  const fits = [{ scaleX: long / WINDOW }, { scaleY: unit }];
  const light = <Animated.Image source={step.bends ? RIM_TURN_ART() : RIM_LIGHT_ART()} resizeMode="stretch" fadeDuration={0} style={[styles.light, runs, tinted]} />;
  if (!step.bends) return <View style={[styles.step, styles.window, { transform: [...lies, ...fits] }]}>{light}</View>;
  // A view of its own for the turn: Android leans a view about the screen's own axis, once it is turned.
  return (
    <View style={[styles.step, { transform: lies }]}>
      <View style={[styles.step, styles.window, { transform: [...round((RIM_ART.corner - RIM_ART.rim / 2) * unit), ...fits] }]}>{light}</View>
    </View>
  );
});

function Views({ ready, rim, dust, scene }: { ready: Ready; rim: Rect; dust: string; scene: SharedValue<BurstScene> }) {
  const steps = RIM_STEPS[ready.steps];
  const order = useDerivedValue(() => (unread() ? [] : liveByShape(scene.value.s)));
  const colours = useDerivedValue(() => (unread() ? "#ffffff" : stepColours(scene.value.rim, steps)));
  const lies = rimLies(steps, rim, PixelRatio.get());
  return (
    <View testID="particles" pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View collapsable={false} style={StyleSheet.absoluteFill}>
        {steps.map((step, i) => ready.gaps[step.knot] && <RimStepView key={`${ready.steps}-${i}`} step={step} nth={i} {...lies[i]} unit={rim.w / RIM_ART.rimW} scene={scene} colours={colours} />)}
      </View>
      {DRAWN_IN.flatMap((shape) =>
        Array.from({ length: ready.shapes[shape] }, (_, nth) => <Piece key={`${shape}-${nth}`} shape={shape} nth={nth} tint={SHAPES[shape] === "soft" ? dust : undefined} scene={scene} order={order} />)
      )}
    </View>
  );
}

export function ParticleLayer({ room: _room, pile, ...props }: EffectsProps) {
  const { scale, rim, dust } = props;
  const reduced = usePrefersReducedMotion();
  const gentle = useReduceFlashes();
  const [ready, setReady] = useState(NOTHING);
  /** The plays whose burst is still to come or to end, and whether one of its owner's flies. */
  const awaited = useRef<{ plays: string[]; own: boolean }>({ plays: [], own: false });
  const seen = useRef<readonly Flight[]>([]);
  const scene = useBurst(props, {
    onOwn: (spawns, lights) => {
      awaited.current.own = true;
      setReady((was) => withMore(was, needsOf(spawns, lights)));
    },
    onIdle: (landed) => {
      const { plays } = awaited.current;
      awaited.current = { plays: plays.slice(plays.indexOf(landed) + 1), own: false };
      if (awaited.current.plays.length === 0) setReady(NOTHING);
    },
  });
  useEffect(() => {
    if (!pile || reduced) return;
    const look = () => {
      const { flights } = pile.get();
      for (const { key, landing } of flights.filter((f) => !seen.current.some((was) => was.key === f.key) && !f.landing.catchUp)) {
        const landed = landedOf(landing, scale, gentle ? null : rim);
        const needs = needsOf(landingSpawns(landed, dust, scale, Math.random), landedLights(landed));
        awaited.current.plays.push(key);
        startTransition(() => setReady((was) => withMore(was, needs)));
      }
      seen.current = flights;
    };
    look();
    return pile.subscribe(look);
  }, [pile, reduced, gentle, rim, scale, dust]);

  return ready === NOTHING ? null : <Views ready={ready} rim={rim} dust={dust} scene={scene} />;
}

const styles = StyleSheet.create({
  piece: { position: "absolute", left: 0, top: 0, width: SIDE, height: SIDE, overflow: "hidden" },
  sheet: { position: "absolute", left: 0, width: (SHEET.width * SIDE) / CELLS[0].w, height: (SHEET.height * SIDE) / CELLS[0].h },
  step: { position: "absolute", left: 0, top: 0, width: WINDOW, height: RIM_LIGHT.thick },
  window: { overflow: "hidden" },
  light: { position: "absolute", left: (WINDOW - WIDE) / 2, top: 0, width: WIDE, height: RIM_LIGHT.thick },
});
