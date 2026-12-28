// tests/native/givenCardStaysLifted.test.tsx — the card chosen for the loser stands lifted until its flight takes it from there, at once.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import { cardSpokenName } from '@/lib/cardNames';
import { emptyRankTally, type Card, type GameState, type Player, type Rank, type Suit } from '@/lib/game/gameEngine';
import { t } from '@/lib/i18n';
import { dealEndMs } from '@/lib/timeline/dealTimeline';
import { choiceOpensAt } from '@/lib/timeline/exchangeTimeline';
import { getAnimatedStyle } from './harness/animatedStyle';
import { setMotion } from './harness/env';
import { activate } from './tapHelpers';

const METRICS = { frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } };
const card = (rank: Rank, suit: Suit): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const seat = (id: string, name: string, hand: Card[]): Player => ({ id, name, hand, type: 'human' });
const RECEIVED = card('2', 'spades');
const GIVEN = card('5', 'hearts');
const KEPT = [card('9', 'clubs'), card('K', 'diamonds'), RECEIVED];

const state = (given: boolean): GameState => ({
  players: [
    seat('player_0', 'Ana', given ? KEPT : [GIVEN, ...KEPT]),
    seat('player_1', 'Bea', given ? [card('4', 'clubs'), GIVEN] : [card('4', 'clubs')]),
    seat('player_2', 'Cesk', [card('6', 'hearts')]),
  ],
  currentTurnIndex: given ? 1 : 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: emptyRankTally(),
  lastMove: { seq: 0, kind: 'deal' },
  exchangePhase: given
    ? { kind: 'settled', winnerIdx: 0, loserIdx: 1, cardFromLoser: RECEIVED, cardToLoser: GIVEN }
    : { kind: 'open', winnerIdx: 0, loserIdx: 1, cardFromLoser: RECEIVED },
});

const noop = () => {};
const table = (given: boolean) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={state(given)}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
      exchangeAnnouncement={{
        visible: given,
        data: { winnerName: 'Ana', loserName: 'Bea', winnerIdx: 0, loserIdx: 1, twoJokers: false, oneWay: false, cardGiven: GIVEN, cardReceived: RECEIVED },
        onDismiss: noop,
      }}
    />
  </SafeAreaProvider>
);

const frame = () => act(async () => jest.advanceTimersByTime(16));
const frames = async (ms: number) => {
  for (let at = 0; at < ms; at += 16) await frame();
};
interface Drawn { x: number; y: number; seen: boolean }
const drawn = (id: string): Drawn | null => {
  const el = screen.queryByTestId(id, { includeHiddenElements: true });
  if (!el) return null;
  const { opacity, transform } = getAnimatedStyle(el) as unknown as { opacity: number; transform: Record<string, number>[] };
  return { x: transform[0].translateX, y: transform[1].translateY, seen: opacity > 0 };
};
const inHand = () => drawn(`hand-card-${GIVEN.id}`);
const flier = () => drawn('exchange-flier-to-loser');

async function chosen() {
  const view = await render(table(false));
  await frames(dealEndMs([4, 1, 1], 600) + choiceOpensAt(false) + 160);
  const rest = inHand()!;
  await activate(screen.getByLabelText(cardSpokenName(GIVEN, t)));
  await frames(1500);
  const lifted = inHand()!;
  expect(lifted.y).toBeLessThan(rest.y - 5);
  /** The hand is as tall as its turn, which goes with the card: a lift goes with it. */
  const stands = () => expect((rest.y - inHand()!.y) / (rest.y - lifted.y)).toBeGreaterThan(0.98);
  return { view, stands };
}

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it('stays where it was lifted, and is off on its way within three frames', async () => {
  const { view, stands } = await chosen();
  await act(async () => view.rerender(table(true)));
  let left = -1;
  for (let i = 0; i < 40 && left < 0; i++) {

    if (flier()?.seen) left = i;
    else {
      expect(inHand()?.seen).toBe(true);
      stands();
      await frame();
    }
  }
  expect(left).toBeGreaterThanOrEqual(0);
  expect(left).toBeLessThanOrEqual(3);
  const from = flier()!;
  await frames(96);
  expect(Math.hypot(flier()!.x - from.x, flier()!.y - from.y)).toBeGreaterThan(8);
  await view.unmount();
});

it('stands lifted for as long as the answer is out, and can still be put back', async () => {
  const { view, stands } = await chosen();
  await activate(screen.getByTestId('btn-gioca'));
  await frames(1000);
  stands();
  await view.unmount();
});

it('under reduced motion is on the slab at once, with nothing falling back', async () => {
  await setMotion('on');
  const { view, stands } = await chosen();
  await act(async () => view.rerender(table(true)));
  for (let i = 0; i < 4 && !flier()?.seen; i++) {
    stands();
    await frame();
  }
  expect(flier()!.seen).toBe(true);
  await view.unmount();
});
