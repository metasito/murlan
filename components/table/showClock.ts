import { Easing, ReduceMotion, useAnimatedReaction, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { PlayForce } from "@/components/impact";
import type { FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import type { PlayHeight } from "@/lib/playGrade";
import { webDeps } from "@/lib/platform";
import { LAMP_SIDES } from "./lampLight";
import type { Lamps } from "./lamps";
import { clothDark, isCue, lampsAt, lampsEased, NO_LIGHT, OVER, showOf, soonAfter, type Cue, type Told } from "./playShow";
import { useLandingReaction } from "./useLandingReaction";
import type { LandingSignal } from "./useFlightClock";

/** A play on its way down whose light begins before it lands: `ms` is its show's own time (`showMs`), under 0, or `OVER` once its throw is withdrawn; `rollMs`: how long its cards take to touch, first to last, where its light `rolls` with them, else 0. */
export interface Falling { key: string; rollMs: number; force: PlayForce; height: PlayHeight; by: FlyDirection; ms: number }

/** `pile` and `cloth`: the light on the cloth, near the cards and all over it (`ClothLight`); `dark`: its going dark (`ClothDark`). */
export interface Shown { falling: SharedValue<Falling | null>; dark: SharedValue<number>; pile: SharedValue<number>; cloth: SharedValue<number>; /** Lights what is no landing, for the player on this side. */ cue: (of: Cue, by: FlyDirection) => void }

/**
 * The one clock of the light a play sets off: driven by the flight until its cards touch, by itself after that. It alone moves
 * the lamps' `dip`, `swell` and `own` for a play, writes only what changes, and hands what is left of a show that is cut short
 * over to the next one.
 */
export function useShowClock(landing: SharedValue<LandingSignal>, lamps: Lamps, /** Whose lamp burns now. */ turn: FlyDirection | null): Shown {
  const reduceMotion = usePrefersReducedMotion();
  const gentle = useReduceFlashes() || reduceMotion;
  const ms = useOwnedValue(OVER);
  const play = useSharedValue<{ tier: LandingSignal["tier"] | Cue; height: PlayHeight; by: FlyDirection; calm: boolean }>({ tier: "single", height: 0, by: "bottom", calm: false });
  const told = useSharedValue<Told>(NO_LIGHT);
  const left = useSharedValue<{ light: Told; atMs: number }>({ light: NO_LIGHT, atMs: 0 });
  const brightAt = useSharedValue(Number.NEGATIVE_INFINITY);
  const falling = useSharedValue<Falling | null>(null);
  const dark = useSharedValue(0);
  const pile = useSharedValue(0);
  const cloth = useSharedValue(0);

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
      }
      ms.set(now.ms);
    },
    webDeps([falling, ms, left, told, play, gentle])
  );
  useLandingReaction(landing, (l) => {
    "worklet";
    if (l.catchUp) return;
    const { height } = l.grade;
    const calm = gentle || soonAfter(l.tier, l.at - brightAt.value);
    if (showOf(l.tier, height, calm).back) brightAt.set(l.at);
    if (ms.value >= 0) left.set({ light: told.value, atMs: 0 });
    play.set({ tier: l.tier, height, by: l.from, calm });
    const { endMs } = showOf(l.tier, height, calm);
    ms.set(0);
    ms.set(withTiming(endMs, { duration: endMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });
  const cue = (of: Cue, by: FlyDirection) => {
    // A play on its way down or still lit outranks it.
    const now = ms.get();
    const { tier, height, calm } = play.get();
    if (now < 0 || (!isCue(tier) && now < showOf(tier, height, calm).endMs)) return;
    left.set({ light: told.get(), atMs: 0 });
    play.set({ tier: of, height: 0, by, calm: gentle });
    const { endMs } = showOf(of, 0, gentle);
    ms.set(0);
    ms.set(withTiming(endMs, { duration: endMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  };
  useAnimatedReaction(
    () => ms.value,
    (now) => {
      const { tier, height, by, calm } = play.value;
      const was = told.value;
      const next = lampsEased(lampsAt(showOf(tier, height, calm), now, by, turn), left.value.light, now - left.value.atMs);
      if (next.dip !== was.dip) lamps.dip.set(next.dip);
      if (next.swell !== was.swell) lamps.swell.set(next.swell);
      for (const side of LAMP_SIDES) if (next.own[side] !== was.own[side]) lamps.own[side].set(next.own[side]);
      const shade = clothDark(next);
      if (shade !== dark.value) dark.set(shade);
      if (next.pile !== was.pile) pile.set(next.pile);
      if (next.cloth !== was.cloth) cloth.set(next.cloth);
      told.set(next);
    },
    webDeps([ms, play, told, left, lamps, turn, dark, pile, cloth])
  );
  return { falling, dark, pile, cloth, cue };
}
