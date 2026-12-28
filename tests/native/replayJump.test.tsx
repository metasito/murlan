// tests/native/replayJump.test.tsx — however a replay reaches a move, the cloth has the trick the tape has there.
import { it, expect, jest, afterEach } from '@jest/globals';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'r1' }),
}));

import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { cardSpokenName } from '@/lib/cardNames';
import { buildCombination, type Card } from '@/lib/game/gameEngine';
import { t } from '@/lib/i18n';
import { card as c } from '../support/game';
import { queriesSettled, renderApp } from './harness/renderApp';
import { route } from './mocks/http';

const JACKS = [c('J', 'spades'), c('J', 'clubs'), c('J', 'hearts'), c('J', 'diamonds')];
/** Two tricks: four plays with a pass between that closes nothing, a bomb, the pass that closes it, and the next lead. */
const PLAYS: [seat: number, cards: Card[] | null][] = [
  [0, [c('3', 'spades')]],
  [1, [c('5', 'hearts')]],
  [2, null],
  [0, [c('2', 'clubs')]],
  [1, JACKS],
  [2, null],
  [0, null],
  [1, [c('Q', 'hearts')]],
];
const REPLAY = {
  id: 'r1',
  finishedAt: '2026-10-16T10:00:00.000Z',
  gameMode: 'free_for_all',
  seats: ['Ana', 'Besi', 'Gent'].map((name, seatIndex) => ({ seatIndex, userId: `u${seatIndex}`, name })),
  finishingOrder: [],
  moves: PLAYS.map(([seat, cards]) => ({ seat, combo: cards && buildCombination(cards), handCounts: [5, 5, 5] })),
};
/** What lies on the cloth once each move, counted from 1, has been shown. */
const LIES: Record<number, Card[]> = {
  2: [c('3', 'spades'), c('5', 'hearts')],
  3: [c('3', 'spades'), c('5', 'hearts')],
  4: [c('3', 'spades'), c('5', 'hearts'), c('2', 'clubs')],
  5: [c('3', 'spades'), c('5', 'hearts'), c('2', 'clubs'), ...JACKS],
  7: [],
  8: [c('Q', 'hearts')],
};

const ReplayScreen = require('@/app/(online)/replay').default as React.ComponentType;
const METRICS = { frame: { x: 0, y: 0, width: 800, height: 400 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const settle = async () => {
  for (let i = 0; i < 40; i++) await act(async () => void jest.advanceTimersByTime(50));
};
const step = async () => {
  await fireEvent.press(screen.getByLabelText(t('replay.nextA11yLabel')));
  await settle();
};
const jumpTo = async (move: number) => {
  await fireEvent.press(screen.getByLabelText(new RegExp(`^Move ${move}:`)));
  await settle();
};
const onCloth = () => {
  const pile = within(screen.getByTestId('pile-area', { includeHiddenElements: true }));
  return PLAYS.flatMap(([, cards]) => cards ?? []).filter((card) => pile.queryAllByLabelText(cardSpokenName(card, t), { includeHiddenElements: true }).length > 0);
};
const names = (cards: Card[]) => cards.map(({ id }) => id);

afterEach(() => {
  jest.useRealTimers();
});

it.each([
  ['forward over what was never shown', [5]],
  ['back under a play already shown', [5, 4]],
  ['from one trick into the one before', [8, 4]],
  ['from one trick into the one after', [4, 8]],
  ['back past a pass', [5, 3]],
])('lays the whole trick %s, and goes on from there move by move', async (_, jumps) => {
  route('GET', '/api/replays/r1', { body: REPLAY });
  const view = await renderApp(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ReplayScreen />
    </SafeAreaProvider>,
    { user: { id: 'u0', username: 'Ana' } }
  );
  await queriesSettled();
  jest.useFakeTimers();
  await fireEvent.press(screen.getByLabelText(new RegExp(t('replay.movesToggleA11yLabel'))));
  for (const move of jumps) {
    await jumpTo(move);
    expect([move, names(onCloth())]).toEqual([move, names(LIES[move])]);
  }
  for (let move = jumps[jumps.length - 1] + 1; move <= PLAYS.length; move++) {
    await step();
    if (LIES[move]) expect([move, names(onCloth())]).toEqual([move, names(LIES[move])]);
  }
  await view.unmount();
});
