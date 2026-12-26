// tests/native/roundOutcomeOnTheFelt.test.tsx — each round outcome's moment on the felt, through GameTable's own wiring (#1469).
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render, within, type RenderResult } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import type { Combination, GameState, Player } from '@/lib/game/gameEngine';
import * as feedback from '@/lib/device/feedback';
import { bootFeedback, settle } from './helpers/feedback';
import { card, PAIR } from './helpers/landing';
import { setMotion } from './harness/env';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};
const noop = () => {};
const LAST: Combination = { type: 'pair', cards: [card('k1', 'K', 'clubs'), card('k2', 'K', 'diamonds')], strength: 13 };

type Outcome = 'won' | 'lost' | 'neutral' | 'draw';
const CASES: { outcome: Outcome; teams: boolean; finishingOrder: string[] }[] = [
  { outcome: 'won', teams: false, finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'] },
  { outcome: 'won', teams: true, finishingOrder: ['player_0', 'player_3', 'player_1', 'player_2'] },
  { outcome: 'lost', teams: false, finishingOrder: ['player_1', 'player_2', 'player_3', 'player_0'] },
  { outcome: 'neutral', teams: false, finishingOrder: ['player_1', 'player_0', 'player_2', 'player_3'] },
  { outcome: 'draw', teams: true, finishingOrder: ['player_0', 'player_1', 'player_2', 'player_3'] },
];

const seat = (i: number, teams: boolean): Player => ({
  id: `player_${i}`,
  name: `P${i}`,
  hand: [],
  type: 'human',
  ...(teams ? { team: i === 0 || i === 3 ? 'A' : 'B' } : {}),
});

const table = ({ teams, finishingOrder }: (typeof CASES)[number], over: boolean, scored = over) => {
  const state: GameState = {
    players: [0, 1, 2, 3].map((i) => seat(i, teams)),
    currentTurnIndex: 3,
    lastPlayedCombination: over ? LAST : PAIR,
    lastPlayedBy: over ? 3 : 2,
    passCount: 0,
    gameMode: teams ? 'teams' : 'free_for_all',
    roundOver: over,
    finishingOrder: over ? finishingOrder : [],
    openingCard: null,
    playedRanks: aThreePlayed(),
    lastMove: { seq: 0, kind: "deal" },
  };
  const placementPoints = scored ? Object.fromEntries(finishingOrder.map((id, i) => [id, 3 - i])) : {};
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable gameState={state} placementPoints={placementPoints} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
    </SafeAreaProvider>
  );
};

const lit = (r: RenderResult) => r.queryAllByTestId('pile-card-lit', { includeHiddenElements: true }).length;
const litSeats = (r: RenderResult) =>
  ['side-seat-left', 'top-seat', 'side-seat-right'].filter(
    (id) => within(r.getByTestId(id)).getByTestId('seat-ring').props.dataSet?.seatLit === 'true'
  );

async function closeRound(c: (typeof CASES)[number]) {
  const r = await render(table(c, false));
  await settle(2000);
  await bootFeedback();
  const sent = jest.spyOn(feedback, 'event');
  await act(async () => r.rerender(table(c, true)));
  await act(async () => {
    jest.advanceTimersByTime(16);
  });
  const litBeforeLanding = lit(r);
  const seatsBeforeLanding = litSeats(r);
  await settle(1500);
  return { r, sent, litBeforeLanding, seatsBeforeLanding };
}

describe("a round's outcome on the felt", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  // Seat 3 closes every case: the viewer's partner in teams, an opponent otherwise.
  it.each(CASES)(
    '$outcome (teams: $teams): once the last card lands, the closing seat is off move and the closing card is lit only for a win the winning team closed; ' +
      'the next deal puts out the card',
    async (c) => {
      const { r, litBeforeLanding, seatsBeforeLanding } = await closeRound(c);

      expect(seatsBeforeLanding).toEqual(['side-seat-left']);
      expect(litSeats(r)).toEqual([]);

      expect(litBeforeLanding).toBe(0);
      expect(lit(r)).toBe(c.outcome === 'won' && c.teams ? 1 : 0);

      await act(async () => r.rerender(table(c, false)));
      await settle(100);
      expect(lit(r)).toBe(0);
      await r.unmount();
    }
  );

  // Online, a teams round's scores (`game:round_over`) trail the state that ends it: the outcome is pending until they come.
  it.each([['while the card flies', 16], ['after it landed', 1500]] as const)('a teams win scored %s lights the closing card once both have happened', async (_, ms) => {
    const won = CASES[1];
    const r = await render(table(won, false));
    await settle(2000);
    await bootFeedback();
    await act(async () => r.rerender(table(won, true, false)));
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
    expect(lit(r)).toBe(0);
    await act(async () => r.rerender(table(won, true, true)));
    await settle(1500);
    expect(lit(r)).toBe(1);
    await r.unmount();
  });

  it.each(CASES)('$outcome (teams: $teams) under reduced motion still plays its sting', async (c) => {
    await setMotion('on');
    const { r, sent } = await closeRound(c);
    expect(sent.mock.calls.some(([ms]) => ms.some((m) => m.kind === 'roundOver'))).toBe(true);
    await r.unmount();
  });
});
