// The table at rest (#1261): 40 motes lit only inside the lamp's cone, and a moth crossing the light, played by the compositor.
// Each mote is a loop (moteTracks.ts) simulated once; the lamp settling on a seat swaps its keyframes for the ones that seat's
// light gives, from a cache, and a flight is a one-shot built as the moth sets off. Nothing here runs per frame; the burst
// canvas (particleLayer) is a separate layer, mounted and idle until something bursts.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { E2E_FAST, e2eMeasure } from "@/lib/e2eConfig";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { AMBIENT_HZ, ambient, ambientHold, steerAmbient, useFrameIntervalMs } from "@/lib/motion";
import { RestAir } from "@/lib/tokens";
import { createAir, isDrawn, M, MOTE_STRIDE, type Air } from "./air";
import { DESIGN, LAMP_TARGETS, LIGHT_ABOVE } from "./lampRig";
import { LAMP_SETTLE_MS, type LampRig } from "./useLampRig";
import { tableRng } from "./particles";
import {
  buildFlight,
  buildMoteLoops,
  createLoopCache,
  FLIGHT_S,
  flightKeyframes,
  loopAlpha,
  loopPlace,
  mothAt,
  moteDelayMs,
  stillAlphas,
  SHADOW_RX_MAX,
  WING_HALF_MAX,
  type FlightStop,
  type MoteLoop,
  type RestLight,
} from "./moteTracks";
import type { CSSAnimationKeyframes } from "react-native-reanimated";

const MS = 1000;

const WING = { w: 4 * WING_HALF_MAX, h: 4 } as const;
const SHADOW = { w: 2 * SHADOW_RX_MAX, h: 12, rot: "0.3rad" } as const;

const styles = StyleSheet.create({
  airBox: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
  anchor: { position: "absolute", left: 0, top: 0, width: 0, height: 0 },
  wings: { position: "absolute", left: -WING.w / 2, top: -WING.h / 2, width: WING.w, height: WING.h, flexDirection: "row" },
  wing: { width: WING.w / 2, height: WING.h, borderRadius: WING.h, backgroundColor: RestAir.moth },
  shadow: { position: "absolute", left: -SHADOW.w / 2, top: -SHADOW.h / 2, width: SHADOW.w, height: SHADOW.h, borderRadius: SHADOW.h, backgroundColor: RestAir.mothShadow, filter: `blur(${RestAir.mothShadowBlur}px)`, transform: [{ rotate: SHADOW.rot }] },
});

/** The mote's own box, at the origin: the animation moves it, and a zero-size box would not be composited. */
const boxOf = (r: number): ViewStyle => ({ position: "absolute", left: 0, top: 0, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: RestAir.mote });

const dotOf = (r: number): ViewStyle => ({ position: "absolute", left: -r, top: -r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: RestAir.mote });

/** The air's own clock: seconds since mount, stopped while the lamp is frozen or the table halted. */
function useAirClock(frozen: boolean) {
  const clock = useRef({ run: -1, acc: 0, on: true });
  const started = useCallback(() => {
    const c = clock.current;
    if (c.run < 0) c.run = performance.now();
    return c;
  }, []);
  const elapsed = useCallback(() => {
    const c = started();
    return c.acc + (c.on ? (performance.now() - c.run) / MS : 0);
  }, [started]);
  useEffect(() => {
    const c = started();
    if (frozen === !c.on) return;
    if (frozen) c.acc = elapsed();
    else c.run = performance.now();
    c.on = !frozen;
  }, [frozen, elapsed, started]);
  return elapsed;
}

/** What the motes play: each one's keyframes under the lamp's light, null where it never lights the mote, and where in its loop each stands. */
interface Playing {
  light: RestLight;
  sets: (CSSAnimationKeyframes | null)[];
  places: number[];
}

type OnNode = (i: number, node: Element | null) => void;

/** A mote's animation always starts running: standing is steered onto it (`MoteLayer`), never written into its style. */
const Mote = memo(function Mote({ loop, keyframes, place, alpha, frameMs, onNode }: { loop: MoteLoop; keyframes: CSSAnimationKeyframes; place: number; alpha: number; frameMs: number; onNode: OnNode }) {
  const motion = useMemo(() => ambient({ keyframes, duration: loop.L * MS, delay: moteDelayMs(place, frameMs) }), [keyframes, loop.L, place, frameMs]);
  const box = useMemo(() => boxOf(loop.r), [loop.r]);
  const ref = useCallback((node: unknown) => onNode(loop.i, node as Element | null), [onNode, loop.i]);
  return <Animated.View ref={ref} testID="air-mote" style={[box, { opacity: alpha }, motion]} />;
});

const Still = memo(function Still({ x, y, r, alpha }: { x: number; y: number; r: number; alpha: number }) {
  return (
    <View style={[styles.anchor, { transform: [{ translateX: x }, { translateY: y }] }]}>
      <View testID="air-mote" style={[dotOf(r), { opacity: alpha }]} />
    </View>
  );
});

const Moth = memo(function Moth({ stops, paused }: { stops: FlightStop[]; paused: boolean }) {
  const body = useMemo(() => ambient({ keyframes: flightKeyframes(stops, "body"), duration: FLIGHT_S * MS, iterations: 1, paused }), [stops, paused]);
  const shadow = useMemo(() => ambient({ keyframes: flightKeyframes(stops, "shadow"), duration: FLIGHT_S * MS, iterations: 1, paused }), [stops, paused]);
  return (
    <>
      <Animated.View style={[styles.anchor, { opacity: 0 }, shadow]}>
        <View style={styles.shadow} />
      </Animated.View>
      <Animated.View style={[styles.anchor, { opacity: 0 }, body]}>
        <View style={styles.wings}>
          <View style={styles.wing} />
          <View style={styles.wing} />
        </View>
      </Animated.View>
    </>
  );
});

const neverHalts = () => () => {};
const notHalted = () => false;

export function MoteLayer({ rig }: { rig: Pick<LampRig, "lamp" | "now" | "sx" | "sy"> & Partial<Pick<LampRig, "stillLight" | "tracks">> }) {
  const { lamp, now, stillLight, tracks, sx, sy } = rig;
  const reduced = usePrefersReducedMotion();
  const frameMs = useFrameIntervalMs();
  const [frozen, setFrozen] = useState(false);
  const halted = useSyncExternalStore(tracks?.onHalt ?? neverHalts, tracks?.halted ?? notHalted);
  const standing = frozen || halted;
  const elapsed = useAirClock(standing);
  const [air] = useState<Air>(() => createAir(tableRng()));
  const [loops, setLoops] = useState<MoteLoop[] | null>(null);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [still, setStill] = useState<number[] | null>(null);
  const [flight, setFlight] = useState<{ id: number; stops: FlightStop[]; at: number } | null>(null);
  const [rng] = useState(tableRng);
  const nextMoth = useRef(air.mothAt);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useMemo(() => (ambientHold ? { hz: AMBIENT_HZ, fn: ambientHold } : undefined), []);
  const cache = useMemo(() => (loops ? createLoopCache(loops, LAMP_TARGETS.length, undefined) : null), [loops]);
  const shown = useRef<Playing | null>(null);
  const nodes = useRef(new Map<number, Element>());
  const onNode = useCallback<OnNode>((i, node) => {
    if (node) nodes.current.set(i, node);
    else nodes.current.delete(i);
  }, []);
  const committed = useRef<Playing | null>(null);
  // Standing holds the motes where they are instead of re-rendering them: after the commit that stands the table, and after any
  // commit while it stands, since new keyframes start a new animation that runs. `play()` only on the way out, as it would release
  // an animation a test harness holds.
  const stood = useRef(false);
  useLayoutEffect(() => {
    committed.current = playing;
    if (standing) nodes.current.forEach((node) => steerAmbient(node, { paused: true }));
    else if (stood.current) nodes.current.forEach((node) => steerAmbient(node, { paused: false }));
    stood.current = standing;
  }, [playing, standing, frameMs]);

  const lightNow = useCallback((): RestLight => {
    const s = now();
    return { x: s.tx, ly: s.ty - LIGHT_ABOVE, level: s.lvlT, r: s.tr, ph: s.ph, t: s.t };
  }, [now]);

  const rebuild = useCallback(() => {
    const light = lightNow();
    if (reduced) {
      shown.current = null;
      setPlaying(null);
      setFlight(null);
      setStill(stillAlphas(air, light));
      return;
    }
    if (!loops || !cache) return;
    const { sets } = e2eMeasure("mote-build", () => cache(light, hold));
    const clock = elapsed();
    const places = loops.map((l) => loopPlace(l, clock, AMBIENT_HZ));
    // Unchanged keyframes already on the page are moved, not re-rendered: a re-render has Reanimated re-serialise every mote's keyframes on the main thread.
    if (shown.current?.sets === sets && committed.current === shown.current) {
      shown.current.places = places;
      loops.forEach((l, k) => {
        const node = sets[k] ? nodes.current.get(l.i) : undefined;
        if (node) steerAmbient(node, { place: -moteDelayMs(places[k]!, frameMs) / MS });
      });
      return;
    }
    shown.current = { light, sets, places };
    setStill(null);
    setPlaying(shown.current);
  }, [air, cache, elapsed, frameMs, hold, lightNow, loops, reduced]);

  useEffect(() => {
    const first = setTimeout(() => setLoops((have) => have ?? buildMoteLoops(air, AMBIENT_HZ)), 0);
    return () => clearTimeout(first);
  }, [air]);

  useEffect(() => {
    const next = setTimeout(rebuild, 0);
    return () => clearTimeout(next);
  }, [rebuild]);

  // The air's clock stops in a freeze, and a paused animation stands where it was: on a thaw only each loop's place needs moving.
  const wasFrozen = useRef(false);
  useEffect(() => {
    const thawed = wasFrozen.current && !frozen;
    wasFrozen.current = frozen;
    if (!thawed) return;
    const next = setTimeout(() => {
      rebuild();
      if (E2E_FAST) traceOnset("moment", "air-thaw");
    }, 0);
    return () => clearTimeout(next);
  }, [frozen, rebuild]);

  const flights = useRef(0);
  useEffect(() => {
    if (reduced || standing || !loops) return;
    let gone: ReturnType<typeof setTimeout> | undefined;
    const arm = () =>
      setTimeout(() => {
        const at = elapsed();
        flights.current += 1;
        setFlight({ id: flights.current, stops: buildFlight(lightNow(), 0), at });
        if (E2E_FAST) traceOnset("moment", "moth");
        nextMoth.current = at + 10 + rng() * 5;
        gone = setTimeout(() => setFlight(null), (FLIGHT_S + 0.5) * MS);
        launch = arm();
      }, Math.max(0, nextMoth.current - elapsed()) * MS);
    let launch = arm();
    return () => {
      clearTimeout(launch);
      clearTimeout(gone);
    };
  }, [reduced, standing, loops, elapsed, lightNow, rng]);

  const onMoved = useCallback(() => {
    clearTimeout(settle.current);
    settle.current = setTimeout(rebuild, LAMP_SETTLE_MS);
  }, [rebuild]);
  useEffect(() => () => clearTimeout(settle.current), []);
  useAnimatedReaction(
    () => stillLight?.value ?? null,
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(onMoved);
    }
  );
  useAnimatedReaction(
    () => lamp.value.freeze >= 1,
    (now, before) => {
      if (now !== before) scheduleOnRN(setFrozen, now);
    }
  );

  useTraceSource(
    "motes",
    useCallback(() => {
      if (playing && loops) return loops.filter((l, k) => playing.sets[k] && isDrawn(loopAlpha(l, playing.light, loopPlace(l, elapsed(), AMBIENT_HZ)))).length;
      return still ? still.filter(isDrawn).length : 0;
    }, [playing, loops, still, elapsed])
  );
  useTraceSource(
    "moth",
    useCallback(() => {
      if (!flight) return null;
      const p = mothAt([{ s: flight.at, stops: flight.stops }], elapsed());
      return p && { x: p.mx * sx, y: p.my * sy };
    }, [flight, elapsed, sx, sy])
  );

  const sized = useMemo<ViewStyle>(
    () => ({ position: "absolute", left: 0, top: 0, width: DESIGN.width, height: DESIGN.height, transformOrigin: "top left", transform: [{ scaleX: sx }, { scaleY: sy }] }),
    [sx, sy]
  );
  return (
    <View testID="air" style={styles.airBox} pointerEvents="none">
      <View style={sized}>
        {playing &&
          loops?.map((l, k) => {
            const keyframes = playing.sets[k];
            return keyframes ? <Mote key={l.i} loop={l} keyframes={keyframes} place={playing.places[k]!} alpha={loopAlpha(l, playing.light, playing.places[k]!)} frameMs={frameMs} onNode={onNode} /> : null;
          })}
        {still?.map((a, i) => (isDrawn(a) ? <Still key={i} x={air.m[i * MOTE_STRIDE + M.x]} y={air.m[i * MOTE_STRIDE + M.y]} r={air.m[i * MOTE_STRIDE + M.r]} alpha={a} /> : null))}
        {flight && <Moth key={flight.id} stops={flight.stops} paused={standing} />}
      </View>
    </View>
  );
}
