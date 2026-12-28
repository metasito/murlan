import { jest } from '@jest/globals';
import { useEffect, useSyncExternalStore } from 'react';
import { useShownTurn, useTableFeedback } from '@/components/useTableFeedback';
import { useTableTimeline } from '@/components/table/tableTimeline';
import { act, render, type RenderResult } from '@testing-library/react-native';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { getAnimatedStyle } from '../harness/animatedStyle';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import type { ImpactTier } from '@/components/impact';
import { pileSlots, type CardFrom } from '@/components/flightPose';
import { PileLayer, type Flight, type PileLayerProps } from '@/components/table/pile';
import type { TrickPlay } from '@/components/table/trick';
import { landingPulsesFor } from '@/lib/device/feedback';
import { flightSpec, NO_LANDING, type LandingSignal } from '@/components/table/useFlightClock';
import type { Card, Combination, GameState, LastMove, Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../../support/game';

/** Writes one landing onto the signal, as the flight clock does on its contact frame. */
export function fireLanding(
  signal: SharedValue<LandingSignal>,
  l: { cards: number; heavy?: boolean; mine?: boolean; tier?: ImpactTier; goingOut?: boolean; key?: string; grade?: LandingSignal["grade"]; catchUp?: boolean }
): void {
  const heavy = l.heavy ?? false;
  const mine = l.mine ?? false;
  const tier = l.tier ?? (heavy ? 'bomb' : 'single');
  signal.value = {
    ...NO_LANDING,
    ...l,
    heavy,
    mine,
    tier,
    pulses: landingPulsesFor({ cards: l.cards, bomb: heavy, mine }),
    seq: signal.value.seq + 1,
    at: performance.now(),
  };
}

export const card = (id: string, rank: Card['rank'], suit: Card['suit']): Card =>({ id, rank, suit, isJoker: false });
const seat = (i: number): Player => ({
  id: `player_${i}`,
  name: `P${i}`,
  hand: Array.from({ length: 5 }, (_, k) => card(`s${i}_${k}`, '3', 'spades')),
  type: 'human',
});
export const PAIR: Combination ={ type: 'pair', cards: [card('a', '5', 'clubs'), card('b', '5', 'diamonds')], strength: 5 };
const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const noop = () => {};

/** The viewer's four-seat table mounting on a pair just thrown by seat `by`, which flies on mount; seat 0 is on move. */
export function throwPair(by = 3, catchUp = false) {
  return render(tableAfter({ by, combo: PAIR, catchUp }));
}

/** That table as an element, for `rerender`: `by` threw `combo` and seat `turn` is on move; seat `out` has played its last card. */
export function tableAfter({ by, combo, passCount = 0, turn = 0, catchUp = false, turnSeconds, out }: { by: number; combo: Combination | null; passCount?: number; turn?: number; catchUp?: boolean; turnSeconds?: number; out?: number }) {
  // A distinct count per thrower and pass, so each state this helper draws records its own move.
  const seq = 1 + by * 8 + passCount;
  const lastMove: LastMove =
    combo === null
      ? { seq: 0, kind: 'deal' }
      : passCount > 0
        ? { seq, kind: 'pass', seat: (turn + 1) % 4, closedTrick: false }
        : { seq, kind: 'play', seat: by };
  const state: GameState = {
    players: [0, 1, 2, 3].map((i) => (i === out ? { ...seat(i), hand: [], finishPosition: 1 } : seat(i))),
    currentTurnIndex: turn,
    lastPlayedCombination: combo,
    lastPlayedBy: by,
    passCount,
    gameMode: 'free_for_all',
    roundOver: false,
    finishingOrder: out === undefined ? [] : [seat(out).id],
    openingCard: null,
    playedRanks: aThreePlayed(),
    lastMove,
  };
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable
        gameState={state}
        viewerSeat={0}
        onPlay={noop}
        onPass={noop}
        onQuit={noop}
        onExchangeGive={noop}
        catchUp={catchUp}
        turnTimer={turnSeconds === undefined ? undefined : { seconds: turnSeconds, table: 'offline' }}
      />
    </SafeAreaProvider>
  );
}

/** A play of `cards` thrown from `from`, still in the air. */
export function flightOf(key: string, cards: Card[], from: CardFrom[], reduced = false): Flight {
  const combo = { type: 'single', cards, strength: 0 } as Combination;
  const spec = flightSpec(key, from, pileSlots(cards.length, 60, 400, 84), false, reduced);
  return { key, combo, playedBy: 0, dir: 'bottom', force: 'single', spec, landing: { ...NO_LANDING, cards: cards.length }, roundOver: false, hidden: false };
}

/** `PileLayer` alone, holding `plays` in order, the last on top. */
export function pileOf({ plays = [], ...props }: Partial<PileLayerProps> & { plays?: TrickPlay[] }) {
  return (
    <PileLayer trick={{ plays, swept: null }} flights={[]} signal={makeMutable(NO_LANDING)} onFlightEnd={noop} onSweepEnd={noop}
      roomW={400} scale={1} {...props} />
  );
}

/** `useTableFeedback` on its own timeline, flushed after it as GameTable's last hook does. */
export function useFeedbackOnTimeline({
  currentTurnIndex = 0,
  pileIsOurs = false,
  viewerSeat = 0,
  spectating = false,
  ...state
}: Omit<Parameters<typeof useTableFeedback>[0], 'timeline' | 'pileIsOurs' | 'viewerSeat' | 'spectating'> & { currentTurnIndex?: number; pileIsOurs?: boolean; viewerSeat?: number; spectating?: boolean }) {
  const timeline = useTableTimeline();
  const feedback = useTableFeedback({ ...state, pileIsOurs, viewerSeat, spectating, timeline });
  const { subscribe, now } = useShownTurn(currentTurnIndex, timeline);
  const shownTurnIndex = useSyncExternalStore(subscribe, now);
  useEffect(() => timeline.flush());
  return { ...feedback, shownTurnIndex };
}

/** How far the farthest flying card is drawn from its slot, to a micro-point: at rest the pose's float math leaves ~1e-15. */
export const farthest = (view: RenderResult) =>
  Math.max(
    0,
    ...view.queryAllByTestId('flying-card', { includeHiddenElements: true }).map((el) => {
      const t = ((getAnimatedStyle(el) as { transform?: Record<string, number>[] }).transform ?? []);
      const x = t.find((s) => 'translateX' in s)?.translateX ?? 0;
      const y = t.find((s) => 'translateY' in s)?.translateY ?? 0;
      return Math.round(Math.hypot(x, y) * 1e6) / 1e6;
    })
  );

/** Steps frames until `happened`, recording how far the cards were drawn on each, and when. */
export async function frameOfFirst(view: RenderResult, happened: () => boolean) {
  const drawn: number[] = [];
  const now: number[] = [];
  for (let f = 0; f < 60; f++) {
    await act(async () => {
      jest.advanceTimersByTime(16);
    });
    drawn.push(farthest(view));
    now.push(performance.now());
    if (happened()) return { frame: f, drawn, now };
  }
  throw new Error('never happened');
}
