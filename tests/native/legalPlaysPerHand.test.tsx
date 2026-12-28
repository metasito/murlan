// tests/native/legalPlaysPerHand.test.tsx — whether the hand can beat the pile is
// worked out once per hand, pile and turn; a tap on a card does not ask again.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen, within } from '@testing-library/react-native';
import { activate } from './tapHelpers';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { GameTable } from '@/components/GameTable';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import * as engine from '@/lib/game/gameEngine';
import type { Card, Combination, GameState, Player, Rank, Suit } from '@/lib/game/gameEngine';

jest.mock('@/lib/game/gameEngine', () => {
  const actual = jest.requireActual<typeof import('@/lib/game/gameEngine')>('@/lib/game/gameEngine');
  return { ...actual, getAllValidPlays: jest.fn(actual.getAllValidPlays) };
});

const legalPlays = engine.getAllValidPlays as jest.MockedFunction<typeof engine.getAllValidPlays>;

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const card = (rank: Rank, suit: Suit): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });

const SEVEN_H = card('7', 'hearts');
const SEVEN_C = card('7', 'clubs');
const THREE_S = card('3', 'spades');
const HAND = [THREE_S, SEVEN_H, SEVEN_C];
const PILE = engine.buildCombination([card('5', 'diamonds')]) as Combination;
const JACKS = engine.buildCombination([card('J', 'spades'), card('J', 'hearts')]) as Combination;

const seat = (id: string, name: string): Player => ({ id, name, hand: HAND, type: 'human' });

const state = (over: Partial<GameState> = {}): GameState => ({
  players: [seat('player_0', 'Ana'), seat('player_1', 'Besi')],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: engine.emptyRankTally(),
  lastMove: { seq: 0, kind: 'deal' },
  ...over,
});

const noop = () => {};

const table = (gameState: GameState) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <GameTable
      gameState={gameState}
      viewerSeat={0}
      onPlay={noop}
      onPass={noop}
      onQuit={noop}
      onExchangeGive={noop}
    />
  </SafeAreaProvider>
);

const onPile = (over: Partial<GameState> = {}) => state({ lastPlayedCombination: PILE, lastPlayedBy: 1, ...over });

const tap = async (c: Card) => {
  await act(async () => {
    await activate(screen.getByLabelText(cardSpokenName(c, t)));
  });
};

/** The line round PASSA, which the only move wears twice as wide. */
const passaLine = () => {
  expect(StyleSheet.flatten(screen.getByTestId('btn-passa', { includeHiddenElements: true }).props.style).borderWidth).toBeUndefined();
  return Number(StyleSheet.flatten(screen.getByTestId('btn-passa-surface', { includeHiddenElements: true }).props.style).borderWidth);
};

describe('the legal plays of a hand', () => {
  beforeEach(() => {
    legalPlays.mockClear();
  });

  it('are not counted again when a card is selected', async () => {
    const game = onPile();
    const r = await render(table(game));
    expect(legalPlays).toHaveBeenCalled();
    legalPlays.mockClear();

    await tap(SEVEN_H);
    await tap(SEVEN_C);

    expect(screen.getByLabelText(cardSpokenName(SEVEN_C, t)).props.accessibilityState?.selected).toBe(true);
    expect(legalPlays).not.toHaveBeenCalled();
    await r.unmount();
  });

  it('are not counted at all for a lead, where PASSA is not offered', async () => {
    const r = await render(table(state()));

    expect(screen.getByTestId('btn-passa', { includeHiddenElements: true })).toBeTruthy();
    expect(legalPlays).not.toHaveBeenCalled();
    await r.unmount();
  });

  it('are counted again when the pile changes', async () => {
    const r = await render(table(onPile()));
    legalPlays.mockClear();

    await r.rerender(table(onPile({ lastPlayedCombination: JACKS })));

    expect(legalPlays).toHaveBeenCalled();
    await r.unmount();
  });

  it('still mark PASSA as the only move when nothing beats the pile', async () => {
    const r = await render(table(onPile()));
    const plain = passaLine();
    expect(plain).toBeGreaterThan(0);

    await r.rerender(table(onPile({ lastPlayedCombination: JACKS })));

    expect(passaLine()).toBe(2 * plain);
    expect(within(screen.getByTestId('your-turn', { includeHiddenElements: true })).getByText(t('gameTable.nothingToPlay'), { includeHiddenElements: true })).toBeTruthy();
    await r.unmount();
  });

  it('follow the start card and whether the opening play is made', async () => {
    const r = await render(table(onPile({ openingCard: SEVEN_H })));
    const plain = passaLine();

    await r.rerender(table(onPile({ openingCard: THREE_S })));
    expect(passaLine()).toBe(2 * plain);

    await r.rerender(table(onPile({ openingCard: null })));
    expect(passaLine()).toBe(plain);
    await r.unmount();
  });
});
