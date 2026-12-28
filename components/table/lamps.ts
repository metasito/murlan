import { useEffect, useMemo, useRef, useState } from "react";
import { Easing, ReduceMotion, useAnimatedReaction, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import type { FlyDirection } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Motion, motionMs } from "@/lib/theme";
import { LAMP_SIDES, type LampLevels } from "./lampLight";

/**
 * The lamps over the table, one to a seat and the viewer's hand. `useLamps` alone moves the seats' own; whoever has something
 * to say with the light moves `swell`, `dip` and a seat's `own`, on the UI thread, and brings them back to 0. What the table, its rim and the
 * figures draw follows (lampLight.ts).
 */
export interface Lamps extends Readonly<{ [level in Exclude<keyof LampLevels, "own">]: SharedValue<number> }> {
  own: Readonly<Record<FlyDirection, SharedValue<number>>>;
  /** The seats the light last went between, null while it goes nowhere. */
  pass: SharedValue<Pass | null>;
  /** Whose lamp is to burn, before the light has got there. */
  on: SharedValue<FlyDirection | null>;
}
export interface Pass { from: FlyDirection; to: FlyDirection }

/** A lamp comes up fast and settles, and goes down the same way: together the two always give one lamp's light. */
const GLOWS = Easing.out(Easing.cubic);
/** How far the table lightens once as a seat comes down to its last card. */
const LAST_SWELL = 0.35;

/** The lamps as they stand with the light `on` a seat, for `useLampsFollow` to move. */
export function useLampLevels(on: FlyDirection | null): Lamps {
  const bottom = useOwnedValue(on === "bottom" ? 1 : 0);
  const right = useOwnedValue(on === "right" ? 1 : 0);
  const top = useOwnedValue(on === "top" ? 1 : 0);
  const left = useOwnedValue(on === "left" ? 1 : 0);
  const swell = useOwnedValue(0);
  const dip = useOwnedValue(0);
  const ownBottom = useOwnedValue(0);
  const ownRight = useOwnedValue(0);
  const ownTop = useOwnedValue(0);
  const ownLeft = useOwnedValue(0);
  const pass = useOwnedValue<Pass | null>(null);
  const asked = useOwnedValue(on);
  return useMemo(() => ({ bottom, right, top, left, swell, dip, own: { bottom: ownBottom, right: ownRight, top: ownTop, left: ownLeft }, pass, on: asked }), [bottom, right, top, left, swell, dip, ownBottom, ownRight, ownTop, ownLeft, pass, asked]);
}

/** One lamp burns over the seat `on` the move, or over a round's winner, and none for null. The light stays on a seat that comes down to its last card for one swell, and only then moves on. */
export function useLampsFollow(lamps: Lamps, on: FlyDirection | null, /** The seats that hold one card, a space between them. */ lasts = ""): void {
  const reduceMotion = usePrefersReducedMotion();
  const { swell, pass, on: asked } = lamps;
  const [lastOn, setLastOn] = useState(on);
  if (on !== null && on !== lastOn) setLastOn(on);
  const had = useRef(lasts);
  /** Over 0 while where the light goes next waits. */
  const stays = useOwnedValue(0);
  const next = useOwnedValue({ on, ms: 0 });
  useEffect(() => {
    const called = lastOn !== null && lasts.includes(lastOn) && !had.current.includes(lastOn);
    had.current = lasts;
    if (!called || reduceMotion) return;
    const over = (share: number) => ({ duration: Motion.lastCard * share, easing: GLOWS, reduceMotion: ReduceMotion.Never });
    stays.set(1);
    stays.set(withTiming(0, { duration: Motion.lastCard, reduceMotion: ReduceMotion.Never }));
    swell.set(withSequence(withTiming(LAST_SWELL, over(0.45)), withTiming(0, over(0.55))));
  }, [lasts, lastOn, reduceMotion, stays, swell]);
  useEffect(() => {
    asked.set(on);
    next.set({ on, ms: motionMs("turnLight", reduceMotion) });
  }, [on, reduceMotion, next, asked]);
  useAnimatedReaction(
    () => (stays.get() > 0 ? null : next.get()),
    (goes) => {
      if (goes === null) return;
      const from = LAMP_SIDES.find((side) => lamps[side].get() > 0.5);
      if (goes.on !== from) pass.set(from && goes.on && goes.ms > 0 ? { from, to: goes.on } : null);
      for (const side of LAMP_SIDES) lamps[side].set(withTiming(side === goes.on ? 1 : 0, { duration: goes.ms, easing: GLOWS, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([stays, next, lamps, pass])
  );
}

export function useLamps(on: FlyDirection | null, lasts?: string): Lamps {
  const lamps = useLampLevels(on);
  useLampsFollow(lamps, on, lasts);
  return lamps;
}

/** How strongly each lamp burns now. */
export function levelsOf(lamps: Lamps): LampLevels {
  "worklet";
  return { bottom: lamps.bottom.get(), right: lamps.right.get(), top: lamps.top.get(), left: lamps.left.get(), swell: lamps.swell.get(), dip: lamps.dip.get(), own: { bottom: lamps.own.bottom.get(), right: lamps.own.right.get(), top: lamps.own.top.get(), left: lamps.own.left.get() } };
}
