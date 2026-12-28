// tests/native/throwRenders.compiled.test.tsx — which cards a throw renders, under the React Compiler
// the app ships with: the hand's places only as the viewer's turn starts or ends and its faces only as a card leaves it, a thrown card only as it
// leaves and as it lands.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { actingSeat, applyMove, type Card, type GameState } from '@/lib/game/gameEngine';
import type * as CardRects from '@/components/table/useCardRects';
import { aThreePlayed, card, seat, state } from '../support/game';
import { settle } from './helpers/feedback';

const mockSlots: Record<string, number> = {};
const mockFaces: Record<string, number> = {};

jest.mock('@/components/table/useCardRects', () => {
  const actual = jest.requireActual<typeof CardRects>('@/components/table/useCardRects');
  return {
    ...actual,
    useCardRect: (...a: Parameters<typeof actual.useCardRect>) => {
      mockSlots[a[1]] = (mockSlots[a[1]] ?? 0) + 1;
      return actual.useCardRect(...a);
    },
  };
});
jest.mock('@/components/CardView', () =>
  (require('./helpers/renderCounts') as typeof import('./helpers/renderCounts')).renderCounts('@/components/CardView', ['CardView'], (_, p) => {
    const { card: c } = p as { card: Card };
    mockFaces[c.id] = (mockFaces[c.id] ?? 0) + 1;
  })
);

const { GameTable } = require('@/components/GameTable') as typeof import('@/components/GameTable');

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const noop = () => {};
const table = (s: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable gameState={s} viewerSeat={0} onPlay={noop} onPass={noop} onQuit={noop} onExchangeGive={noop} />
  </SafeAreaProvider>
);

const OWN = card('4', 'spades');
const LEFT = [card('6', 'hearts'), card('7', 'clubs'), card('9', 'clubs'), card('10', 'hearts'), card('J', 'spades'), card('K', 'diamonds')];
const NEXT = card('5', 'diamonds');
const LAST = card('8', 'clubs');
const dealt = state({
  players: [
    seat(0, [OWN, ...LEFT]),
    seat(1, [LAST, card('Q', 'clubs')]),
    seat(2, [card('3', 'clubs'), card('Q', 'hearts')]),
    seat(3, [NEXT, card('Q', 'spades')]),
  ],
  lastPlayedBy: -1,
  playedRanks: aThreePlayed(),
});

const inHand = (counts: Record<string, number>, at = '') => LEFT.map((c) => counts[at + c.id] ?? 0);
const all = (n: number) => LEFT.map(() => n);

/** Every card's renders while `run` runs: `slots` its place in the hand or on the pile, `faces` the drawing inside it. */
async function rendersOf(run: () => Promise<unknown>) {
  for (const counts of [mockSlots, mockFaces]) for (const k of Object.keys(counts)) delete counts[k];
  await run();
  return { slots: { ...mockSlots }, faces: { ...mockFaces } };
}

describe('a throw', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(noop);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('runs as the React Compiler compiled it', () => {
    expect(String((GameTable as unknown as { type?: object }).type ?? GameTable)).toMatch(/_compilerRuntime\.c\)\(\d+\)/);
  });

  it("renders the hand once in the viewer's own throw and not again until the turn returns, and the thrown card as it leaves and lands", async () => {
    const view = await render(table(dealt));
    await settle(3000);
    let s = dealt;
    const move = async (seatIndex: number, thrown: Card | null) => {
      expect(actingSeat(s)).toBe(seatIndex);
      const r = applyMove(s, seatIndex, thrown ? { kind: 'play', cardIds: [thrown.id] } : { kind: 'pass' });
      if (!r.ok) throw new Error(r.code);
      s = JSON.parse(JSON.stringify(r.state));
      const leaving = await rendersOf(() => act(async () => view.rerender(table(s))));
      const inAir = view.queryAllByTestId('flying-card', { includeHiddenElements: true }).length;
      const landing = await rendersOf(() => settle(1500));
      expect(view.queryAllByTestId('flying-card', { includeHiddenElements: true })).toHaveLength(0);
      const pile = (at: typeof leaving) => (thrown ? { slot: at.slots[`pile:${thrown.id}`] ?? 0, face: at.faces[thrown.id] ?? 0 } : null);
      return {
        hand: { slots: inHand(leaving.slots, 'hand:'), faces: inHand(leaving.faces) },
        handAfter: { slots: inHand(landing.slots, 'hand:'), faces: inHand(landing.faces) },
        inAir,
        leaving: pile(leaving),
        landing: pile(landing),
      };
    };
    const still = { slots: all(0), faces: all(0) };
    const once = { slots: all(1), faces: all(1) };
    const throwOf = { inAir: 1, leaving: { slot: 1, face: 1 }, landing: { slot: 1, face: 0 }, handAfter: still };

    expect([await move(0, OWN), await move(3, NEXT), await move(2, null), await move(1, LAST)]).toEqual([
      { ...throwOf, hand: once },
      { ...throwOf, hand: still },
      { inAir: 0, leaving: null, landing: null, hand: still, handAfter: still },
      { ...throwOf, hand: { ...once, faces: all(0) } },
    ]);
    expect(actingSeat(s)).toBe(0);
    await view.unmount();
  });
});
