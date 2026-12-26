import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { bootFeedback, haptics, sounds } from './helpers/feedback';
import { GameTable } from '@/components/GameTable';
import { t } from '@/lib/i18n';
import type { Card, Combination, GameState, Player } from '@/lib/game/gameEngine';
import { aThreePlayed } from '../support/game';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const card = (rank: Card['rank'], suit: Card['suit']): Card => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });
const HAND = [card('7', 'hearts'), card('9', 'clubs')];
const single = (c: Card): Combination => ({ type: 'single', cards: [c], strength: 9 });
const seat = (id: string, name: string): Player => ({ id, name, hand: HAND, type: 'human' });

const state = (over: Partial<GameState>): GameState => ({
  players: [seat('player_0', 'Ana'), seat('player_1', 'Besi')],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  ...over,
});

const mount = (gameState: GameState, onPass: () => void) =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <GameTable
        gameState={gameState}
        viewerSeat={0}
        onPlay={() => {}}
        onPass={onPass}
        onQuit={() => {}}
        onExchangeGive={() => {}}
      />
    </SafeAreaProvider>
  );

const hidden = { includeHiddenElements: true };

describe('tapping PASSA when the viewer must lead', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    await bootFeedback();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('refuses with the reject haptic, sound and the lead hint, without passing', async () => {
    const onPass = jest.fn();
    const r = await mount(state({}), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).not.toHaveBeenCalled();
    expect(haptics()).toContain('rigid');
    expect(sounds().filter((s) => s === 'reject')).toHaveLength(1);
    expect(
      within(screen.getByTestId('notice-rejectFloat', hidden)).getByText(t('gameTable.passLeadHint'), hidden)
    ).toBeTruthy();

    await r.unmount();
  });

  it('stays operable to assistive tech and says why in its name', async () => {
    const r = await mount(state({}), jest.fn());

    const props = screen.getByTestId('btn-passa', { includeHiddenElements: true }).props;
    expect(props.accessibilityState?.disabled).toBe(false);
    expect(props.accessibilityLabel).toBe(t('gameTable.passA11yLead'));

    await r.unmount();
  });

  it('stays inert off the viewer’s turn', async () => {
    const onPass = jest.fn();
    const r = await mount(state({ currentTurnIndex: 1 }), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).not.toHaveBeenCalled();
    expect(sounds().filter((s) => s === 'reject')).toHaveLength(0);
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();
    expect(screen.getByTestId('btn-passa', { includeHiddenElements: true }).props.accessibilityState?.disabled).toBe(true);

    await r.unmount();
  });

  it('still passes when passing is allowed', async () => {
    const onPass = jest.fn();
    const r = await mount(state({ lastPlayedCombination: single(card('K', 'hearts')), lastPlayedBy: 1 }), onPass);

    await act(async () => {
      fireEvent.press(screen.getByTestId('btn-passa', { includeHiddenElements: true }));
    });

    expect(onPass).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('notice-rejectFloat', hidden)).toBeNull();

    await r.unmount();
  });
});
