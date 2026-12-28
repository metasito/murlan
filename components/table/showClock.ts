import { useEffect } from "react";
import { Easing, ReduceMotion, useAnimatedReaction, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { litBy, type PlayForce } from "@/components/impact";
import type { FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { Motion } from "@/lib/theme";
import { inBackground, useOwnedValue } from "@/lib/motion";
import type { PlayHeight } from "@/lib/playGrade";
import { webDeps } from "@/lib/platform";
import { LAMP_SIDES } from "./lampLight";
import type { Lamps } from "./lamps";
import { clothDark, drawnIn, isCue, lampsAt, lampsEased, NO_LIGHT, OVER, showOf, soonAfter, standingOf, type Cue, type Standing, type Told } from "./playShow";
import { useLandingReaction } from "./useLandingReaction";
import type { LandingSignal } from "./useFlightClock";

/** A play on its way down whose light begins before it lands: `ms` is its show's own time (`showMs`), under 0, or `OVER` once its throw is withdrawn; `rollMs`: how long its cards take to touch, first to last, where its light `rolls` with them, else 0. */
export interface Falling { key: string; rollMs: number; force: PlayForce; height: PlayHeight; by: FlyDirection; lies: Lies; ms: number }
/** Tells `falling` of a throw. The newest holds it: an older play that comes to rest meanwhile gives up only its own. */
export function fallsOn(falling: SharedValue<Falling | null>, throwOf: Falling): void {
  "worklet";
  if (throwOf.ms !== OVER || falling.get()?.key === throwOf.key) falling.set(throwOf);
}
export function stopsFalling(falling: SharedValue<Falling | null>, key: string): void {
  falling.modify((now) => {
    "worklet";
    return now?.key === key ? null : now;
  });
}
/** The middle of a play's cards on the cloth, in the window, and how far they reach across. */
export interface Lies { x: number; y: number; span: number }

interface Lit { tier: LandingSignal["tier"] | Cue; height: PlayHeight; by: FlyDirection; calm: boolean }
/** Whether a show is on, or on its way down with its play. */
export function showRuns({ ms, play }: Pick<Shown, "ms" | "play">): boolean {
  "worklet";
  const { tier, height, calm } = play.value;
  return ms.value < showOf(tier, height, calm).endMs;
}

function standsAt({ from, to }: { from: Standing; to: Standing }, k: number): Standing {
  "worklet";
  if (k === 1) return to;
  const mixed = (a: number, b: number) => a + (b - a) * k;
  return { dark: mixed(from.dark, to.dark), own: { bottom: mixed(from.own.bottom, to.own.bottom), right: mixed(from.own.right, to.own.right), top: mixed(from.own.top, to.own.top), left: mixed(from.own.left, to.own.left) } };
}

/** `pile` and `cloth`: the light on the cloth, near the cards and all over it (`ClothLight`); `dark`: its going dark (`ClothDark`); `late`: how far the light has drawn in on a turn that runs out (`MoodLight`). */
export interface Shown { falling: SharedValue<Falling | null>; dark: SharedValue<number>; late: SharedValue<number>; pile: SharedValue<number>; cloth: SharedValue<number>; /** The cards whose light it is. */ lies: SharedValue<Lies>; /** Lights what is no landing, for the player on this side, and says whether it did: not under a brighter play, nor while nothing is drawn. */ cue: (of: Cue, by: FlyDirection) => boolean; /** The seconds left of a turn that runs out, 0 once it does not. */ hurry: (secondsLeft: number) => void; /** A show's own time, and what it is for. */ ms: SharedValue<number>; play: SharedValue<Lit> }

/**
 * The one clock of the light a play sets off: driven by the flight until its cards touch, by itself after that. It alone moves
 * the lamps' `dip`, `swell` and `own` for a play, writes only what changes, and hands what is left of a show that is cut short
 * over to the next one.
 */
export function useShowClock(landing: SharedValue<LandingSignal>, lamps: Lamps, /** Whose lamp burns now. */ turn: FlyDirection | null, standing: Standing = standingOf([], [])): Shown {
  const reduceMotion = usePrefersReducedMotion();
  const gentle = useReduceFlashes() || reduceMotion;
  const ms = useOwnedValue(OVER);
  const play = useSharedValue<Lit>({ tier: "single", height: 0, by: "bottom", calm: false });
  const told = useSharedValue<Told>(NO_LIGHT);
  const left = useSharedValue<{ light: Told; atMs: number }>({ light: NO_LIGHT, atMs: 0 });
  const brightAt = useSharedValue(Number.NEGATIVE_INFINITY);
  const falling = useSharedValue<Falling | null>(null);
  const dark = useSharedValue(0);
  const pile = useSharedValue(0);
  const cloth = useSharedValue(0);
  const lies = useSharedValue<Lies>({ x: 0, y: 0, span: 0 });

  useAnimatedReaction(
    () => falling.value,
    (now) => {
      if (now === null || now.ms === OVER) {
        if (ms.value < 0) ms.set(OVER);
        return;
      }
      if (ms.value >= 0) {
        left.set({ light: told.value, atMs: now.ms });
        play.set({ tier: now.force, height: now.height, by: now.by, calm: gentle });
        lies.set(now.lies);
      }
      ms.set(now.ms);
    },
    webDeps([falling, ms, left, told, play, lies, gentle])
  );
  useLandingReaction(landing, (l) => {
    "worklet";
    if (l.catchUp) return;
    const { height } = l.grade;
    const { tier, by } = litBy(l);
    const calm = gentle || soonAfter(tier, l.at - brightAt.value);
    if (showOf(tier, height, calm).back) brightAt.set(l.at);
    // What its fall began and it goes on with is not handed over.
    const goesOn = ms.value < 0 && play.value.tier === tier && play.value.height === height && play.value.calm === calm;
    if (!goesOn) left.set({ light: told.value, atMs: 0 });
    play.set({ tier, height, by, calm });
    lies.set({ x: l.x, y: l.y, span: l.span });
    const { endMs } = showOf(tier, height, calm);
    ms.set(0);
    ms.set(withTiming(endMs, { duration: endMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });
  const { bottom, right, top, left: leftLamp } = lamps;
  const stood = useSharedValue({ from: standing, to: standing });
  const settled = useOwnedValue(1);
  const late = useOwnedValue(0);
  const keys = JSON.stringify(standing);
  useEffect(() => {
    const to = JSON.parse(keys) as Standing;
    if (JSON.stringify(stood.get().to) === keys) return;
    stood.set({ from: standsAt(stood.get(), settled.get()), to });
    settled.set(0);
    settled.set(withTiming(1, { duration: Motion.duration.reveal, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never }));
  }, [keys, stood, settled]);
  const hurry = (secondsLeft: number) => late.set(withTiming(drawnIn(secondsLeft), { duration: secondsLeft === 0 ? Motion.duration.notice : Motion.duration.travel, reduceMotion: ReduceMotion.Never }));
  const cue = (of: Cue, by: FlyDirection): boolean => {
    // A play on its way down or still lit outranks it.
    const now = ms.get();
    const { tier, height, calm } = play.get();
    if (inBackground() || now < 0 || (!isCue(tier) && now < showOf(tier, height, calm).endMs)) return false;
    left.set({ light: told.get(), atMs: 0 });
    play.set({ tier: of, height: 0, by, calm: gentle });
    const { endMs } = showOf(of, 0, gentle);
    ms.set(0);
    ms.set(withTiming(endMs, { duration: endMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    return true;
  };
  useAnimatedReaction(
    () => ({ now: ms.value, k: settled.value, lit: { bottom: bottom.value, right: right.value, top: top.value, left: leftLamp.value } }),
    ({ now, k, lit }) => {
      const { tier, height, by, calm } = play.value;
      const was = told.value;
      const next = lampsEased(lampsAt(showOf(tier, height, calm), now, by, turn), left.value.light, now - left.value.atMs);
      if (next.dip !== was.dip) lamps.dip.set(next.dip);
      if (next.swell !== was.swell) lamps.swell.set(next.swell);
      // What stands gives way to a bomb's dark and its light, and to the lamp of a seat that is on move.
      const stands = standsAt(stood.value, k);
      for (const side of LAMP_SIDES) {
        const own = next.own[side] + stands.own[side] * (1 - next.dip) * (1 - Math.min(1, lit[side]));
        if (own !== lamps.own[side].value) lamps.own[side].set(own);
      }
      const shade = clothDark(next) + stands.dark * (1 - next.swell) * (1 - next.dip);
      if (shade !== dark.value) dark.set(shade);
      if (next.pile !== was.pile) pile.set(next.pile);
      if (next.cloth !== was.cloth) cloth.set(next.cloth);
      told.set(next);
    },
    webDeps([ms, bottom, right, top, leftLamp, settled, stood, play, told, left, lamps, turn, dark, pile, cloth])
  );
  return { falling, dark, late, pile, cloth, lies, cue, hurry, ms, play };
}
