// tests/native/keysPressLive.test.tsx — GIOCA and PASSA are drawn in a slice behind the table: a press in between meets the turn as it is.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GameTable } from '@/components/GameTable';
import { cardSpokenName } from '@/lib/cardNames';
import { t } from '@/lib/i18n';
import { buildCombination, emptyRankTally, type Card, type GameState } from '@/lib/game/gameEngine';
import { bootFeedback } from './helpers/feedback';
import { steps } from './helpers/steps';
import { activate } from './tapHelpers';

const mockBehind = { on: false };
jest.mock('@/components/Later', () => {
  const { useState } = jest.requireActual('react') as typeof import('react');
  return {
    ...jest.requireActual<object>('@/components/Later'),
    Later: ({ children }: { children: React.ReactNode }) => {
      const [drawn, setDrawn] = useState(children);
      if (!mockBehind.on && drawn !== children) setDrawn(children);
      return mockBehind.on ? drawn : children;
    },
  };
});

const card = (rank: Card['rank'], suit: Card['suit']): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const HAND = [card('3', 'spades'), card('7', 'hearts'), card('9', 'clubs')];
const SEVEN = HAND[1];
const FIVE = buildCombination([card('5', 'diamonds')]);

function game(turn: number, hand = HAND, over: Partial<GameState> = {}): GameState {
  return {
    players: [
      { id: 'player_0', name: 'Ana', hand, type: 'human' },
      { id: 'player_1', name: 'Luan', hand: [card('K', 'spades'), card('4', 'spades')], type: 'human' },
      { id: 'player_2', name: 'Mira', hand: [card('Q', 'spades'), card('4', 'clubs')], type: 'human' },
    ],
    currentTurnIndex: turn,
    lastPlayedCombination: FIVE,
    lastPlayedBy: 2,
    passCount: 0,
    gameMode: 'free_for_all',
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    playedRanks: emptyRankTally(),
    lastMove: { seq: 1, kind: 'play', seat: 2 },
    ...over,
  };
}

const onPlay = jest.fn<(ids: string[]) => void>();
const onPass = jest.fn<() => void>();
const table = (state: GameState) => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } }}>
    <GameTable gameState={state} viewerSeat={0} onPlay={onPlay} onPass={onPass} onQuit={() => {}} onExchangeGive={() => {}} />
  </SafeAreaProvider>
);
const choose = async (c: Card) => {
  await activate(screen.getByLabelText(cardSpokenName(c, t)));
  await steps(160);
};
const press = (key: 'btn-gioca' | 'btn-passa') => fireEvent.press(screen.getByTestId(key));
/** A finger already down as the table changes: its slot refuses the next touch, and this one is answered as it lifts. */
const lift = (key: 'btn-gioca' | 'btn-passa') =>
  act(async () => (screen.getByTestId(key, { includeHiddenElements: true }).props.onClick as (e: object) => void)({ nativeEvent: {}, stopPropagation: () => {} }));

describe('a key drawn a slice behind the table', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await bootFeedback();
    onPlay.mockClear();
    onPass.mockClear();
    mockBehind.on = false;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('GIOCA plays once for two taps, the second before it is drawn again', async () => {
    const view = await render(table(game(0)));
    await steps(3000);
    await choose(SEVEN);
    await press('btn-gioca');
    expect(onPlay.mock.calls).toEqual([[[SEVEN.id]]]);
    mockBehind.on = true;
    await view.rerender(table(game(1, [HAND[0], HAND[2]], { lastPlayedCombination: buildCombination([SEVEN]), lastPlayedBy: 0, lastMove: { seq: 2, kind: 'play', seat: 0 } })));
    await lift('btn-gioca');
    expect(onPlay).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('GIOCA plays for a tap just as the turn arrives', async () => {
    const view = await render(table(game(2)));
    await steps(3000);
    await choose(SEVEN);
    mockBehind.on = true;
    await view.rerender(table(game(0, HAND, { passCount: 1, lastPlayedBy: 1, lastMove: { seq: 2, kind: 'pass', seat: 2, closedTrick: false } })));
    await steps(3000);
    await press('btn-gioca');
    expect(onPlay.mock.calls).toEqual([[[SEVEN.id]]]);
    await view.unmount();
  });

  it('PASSA passes once for two taps, the second before it is drawn again', async () => {
    const view = await render(table(game(0)));
    await steps(3000);
    await press('btn-passa');
    expect(onPass).toHaveBeenCalledTimes(1);
    mockBehind.on = true;
    await view.rerender(table(game(1, HAND, { passCount: 1, lastMove: { seq: 2, kind: 'pass', seat: 0, closedTrick: false } })));
    await lift('btn-passa');
    expect(onPass).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});
