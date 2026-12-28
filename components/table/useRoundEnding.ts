import { useCallback, useEffect, useEffectEvent, useRef } from "react";
import {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { event, withdraw } from "@/lib/device/feedback";
import { ROUND_BACK, ROUND_IDLE, roundEndingOnsets } from "@/lib/timeline/roundEnding";
import { MATCH_BACK, matchEndingOnsets } from "@/lib/timeline/matchEnding";
import { MatchEnding, RoundEnding } from "@/lib/theme";
import { SEATS_MAX } from "@/shared/seats";

const { close, settled: roundSettled, glowEnd, pileFade: pileFadeAt } = roundEndingOnsets(0);
const { settled: matchSettled } = matchEndingOnsets(SEATS_MAX);

export interface RoundEndingClock {
  /** ms since the landing that ended the round, 0 while that play flies; ROUND_IDLE before any ending. */
  clock: SharedValue<number>;
  pileOpacity: SharedValue<number>;
  /** Jumps a running ending to the settled pill, or a held one to its hold, and says whether it had one to jump. */
  skip: () => boolean;
}

/** A running ending played backwards from where it stands, and then none. */
const backToIdle = ({ to, ms }: { to: number; ms: number }) =>
  withSequence(
    withTiming(to, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.Never }),
    withTiming(ROUND_IDLE, { duration: 0, reduceMotion: ReduceMotion.Never })
  );

export function useRoundEnding({
  ended,
  landed,
  hold = false,
  match = false,
  clearsAt,
  pileEmpty,
  points = 0,
  rows = 1,
  onLanded,
}: {
  ended: boolean;
  /** `usePileFlight`'s `ending.landedAt`: the ending starts there, once it is known. */
  landed: number | null;
  /** Parks the ending on the open pill, re-ranked, until `ended` goes false. */
  hold?: boolean;
  /** Runs `lib/timeline/matchEnding.ts` instead: it settles on the board, which stays until `ended` goes false. */
  match?: boolean;
  /** When the pile gives way to what stands in its place, on the ending's clock; with the next deal, unless told. */
  clearsAt?: number;
  pileEmpty: boolean;
  /** What counts in, which is heard: the viewer's own points, or the most of anybody. */
  points?: number;
  /** How many players' points count in, one after another. */
  rows?: number;
  onLanded?: (landsAt: number) => void;
}): RoundEndingClock {
  const reduceMotion = usePrefersReducedMotion();
  const clock = useSharedValue(ROUND_IDLE);
  const pileOpacity = useSharedValue(1);
  const endedAt = useRef<number | null>(null);
  const started = useRef(false);
  const parked = useRef(false);
  const land = useEffectEvent((at: number) => onLanded?.(at));
  const settled = match ? matchSettled : roundSettled;
  const countsFor = match ? MatchEnding.counted - MatchEnding.gain : (rows - 1) * RoundEnding.gainStep + RoundEnding.countFor;
  const end = match ? matchSettled : hold ? close : glowEnd;

  const runFrom = useCallback(
    (from: number, to: number) => {
      parked.current = to < glowEnd;
      const at = Math.min(from, to);
      clock.set(at);
      clock.set(withTiming(to, { duration: to - at, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    },
    [clock]
  );

  useEffect(() => {
    if (!ended) {
      if (endedAt.current === null) return;
      endedAt.current = null;
      // The next round comes before the glow has faded: a started ending runs on to its end, and one still coming goes back the way it came.
      if (started.current && match && !reduceMotion) {
        const from = Math.min(clock.get(), MATCH_BACK.from);
        clock.set(from);
        clock.set(backToIdle(MATCH_BACK));
      } else if (!started.current || match) {
        cancelAnimation(clock);
        clock.set(ROUND_IDLE);
      } else if (parked.current && !reduceMotion && clock.get() < ROUND_BACK.until) {
        clock.set(backToIdle(ROUND_BACK));
      } else if (parked.current) {
        runFrom(Math.max(clock.get(), reduceMotion ? settled : close), glowEnd);
      }
      started.current = false;
      return;
    }
    if (endedAt.current === null) {
      endedAt.current = performance.now();
      cancelAnimation(clock);
      clock.set(0);
    }
    if (started.current || landed === null) return;
    started.current = true;
    const t0 = Math.max(landed, endedAt.current);
    const now = performance.now();
    runFrom(reduceMotion ? Math.max(now - t0, Math.min(settled, end)) : now - t0, end);
    if (!match) pileOpacity.set(
      withDelay(
        Math.max(0, t0 + (clearsAt === undefined ? pileFadeAt : reduceMotion ? 0 : clearsAt) - now),
        withTiming(0, { duration: RoundEnding.pileFadeFor, reduceMotion: ReduceMotion.Never }),
        ReduceMotion.Never
      )
    );
    land(t0);
  }, [ended, end, settled, match, clearsAt, landed, reduceMotion, clock, pileOpacity, runFrom]);

  // Online the points come a moment after the play that ends the round has landed.
  const counted = useRef<number | null>(null);
  useEffect(() => {
    if (!ended) counted.current = null;
    if (!ended || landed === null || points <= 0 || reduceMotion || counted.current === landed) return;
    counted.current = landed;
    const from = landed + (match ? MatchEnding : RoundEnding).gain;
    if (performance.now() < from) event([{ kind: "count", ms: countsFor, points }], from + countsFor);
  }, [ended, landed, points, match, reduceMotion, countsFor]);
  useEffect(() => (ended ? () => withdraw("count") : undefined), [ended]);

  useEffect(() => {
    if (ended || !pileEmpty) return;
    cancelAnimation(pileOpacity);
    pileOpacity.set(1);
  }, [ended, pileEmpty, pileOpacity]);

  const skip = useCallback(() => {
    const to = Math.min(settled, end);
    if (!started.current || clock.get() >= to) return false;
    runFrom(to, end);
    withdraw("count");
    return true;
  }, [clock, end, settled, runFrom]);

  return { clock, pileOpacity, skip };
}
