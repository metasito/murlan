// tests/native/offlineClockSetting.test.tsx — the offline table keeps the clock the player chose
// (docs/product/GAME-RULES.md § Decisions, "The turn clock"): relaxed counts a follow down for twice the
// standard window before it passes, and off never times it at all.
import { describe, it, expect, jest, afterEach } from '@jest/globals';
import React from 'react';
import { act, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { buildCombination, type Card, type GameState } from '@/lib/game/gameEngine';
import { useGameTable } from '@/context/GameContext';
import { SETTINGS_KEY } from '@/lib/storageKeys';
import { offlineTurnSeconds, type OfflineClock } from '@/lib/game/turnSchedule';
import { aThreePlayed, state } from '../support/game';
import { offlineSave, renderAppHook } from './harness/renderApp';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

import GameScreen from '@/app/game';
import { t, tn } from '@/lib/i18n';

const c = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
/** Ana to answer Luan's 5♠: a follow, the turn the offline clock times. */
const FOLLOWING: GameState = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [c('6'), c('7')], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [c('8'), c('9')], type: 'bot' },
  ],
  currentTurnIndex: 0,
  lastPlayedCombination: buildCombination([c('5')]),
  lastPlayedBy: 1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 1, kind: 'play', seat: 1 },
});

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 47, right: 34, bottom: 0 },
};

const STANDARD = offlineTurnSeconds('standard')!;

const mount = async (clock: OfflineClock) => {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ offlineClock: clock }));
  return renderAppHook(useGameTable, {
    offline: offlineSave(FOLLOWING),
    wrap: (probe) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        {probe}
        <GameScreen />
      </SafeAreaProvider>
    ),
  });
};

const hidden = { includeHiddenElements: true };
const wait = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
const secondsShown = (s: number) => screen.queryByLabelText(`${t('gameTable.a11yYourTurn')} ${tn('gameTable.a11ySecondsLeft', s)}`, hidden);

describe('the offline clock setting', () => {
  afterEach(async () => {
    jest.useRealTimers();
    await AsyncStorage.removeItem(SETTINGS_KEY);
  });

  it('relaxed counts a follow down from twice the standard window, and passes at its end', async () => {
    jest.useFakeTimers();
    const view = await mount('relaxed');
    const relaxed = offlineTurnSeconds('relaxed')!;
    expect(relaxed).toBe(STANDARD * 2);
    await wait(STANDARD * 1000 + 100);
    expect(secondsShown(relaxed - STANDARD)).toBeTruthy();
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 1, kind: 'play' });

    await wait((relaxed - STANDARD) * 1000);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 2, kind: 'pass', seat: 0 });

    await view.unmount();
  });

  it('off draws no countdown and never passes for the player', async () => {
    jest.useFakeTimers();
    const view = await mount('off');
    await wait(1000);
    expect(screen.getByLabelText(t('gameTable.a11yYourTurn'), hidden)).toBeTruthy();

    await wait(STANDARD * 1000 * 4);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 1, kind: 'play' });

    await view.unmount();
  });
});
