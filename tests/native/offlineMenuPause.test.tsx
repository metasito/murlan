// tests/native/offlineMenuPause.test.tsx — offline, the table's menu holds the turn clock
// (docs/product/GAME-RULES.md § Decisions, "The turn clock"): a follow does not run out behind the open
// sheet or while the app is out of sight, and resumes with the time it had when the sheet closes; a bot on move resumes its think the same way, and the menu's "Quit?" holds both until it is answered.
import { describe, it, expect, jest, afterEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { buildCombination, type Card, type GameState } from '@/lib/game/gameEngine';
import { useGameTable } from '@/context/GameContext';
import { aThreePlayed, state } from '../support/game';
import { moveApp } from './helpers/appState';
import { offlineSave, renderAppHook } from './harness/renderApp';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));

import GameScreen from '@/app/game';
import { t, tn } from '@/lib/i18n';
import { BOT_THINK_MS, offlineTurnSeconds } from '@/lib/game/turnSchedule';

const HUMAN_TURN_SECONDS = offlineTurnSeconds('standard')!;

const c = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
/** Ana to answer Luan's 5♠: a follow, which is timed offline. */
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

const mount = () =>
  renderAppHook(useGameTable, {
    offline: offlineSave(FOLLOWING),
    wrap: (probe) => (
      <SafeAreaProvider initialMetrics={METRICS}>
        {probe}
        <GameScreen />
      </SafeAreaProvider>
    ),
  });

const hidden = { includeHiddenElements: true };
const toggleMenu = async () => {
  await act(async () => fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'), hidden)));
};
const wait = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
const secondsShown = (s: number) => screen.queryByLabelText(`${t('gameTable.a11yYourTurn')} ${tn('gameTable.a11ySecondsLeft', s)}`, hidden);

describe('the offline menu', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('holds the turn clock while it is open, and gives back the time that was left', async () => {
    jest.useFakeTimers();
    const view = await mount();
    const SPENT = 5;
    await wait(SPENT * 1000 + 100);
    expect(secondsShown(HUMAN_TURN_SECONDS - SPENT)).toBeTruthy();

    await toggleMenu();
    await wait(HUMAN_TURN_SECONDS * 1000 * 2);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 1, kind: 'play' });

    await toggleMenu();
    await wait(100);
    expect(secondsShown(HUMAN_TURN_SECONDS - SPENT)).toBeTruthy();

    await wait((HUMAN_TURN_SECONDS - SPENT) * 1000);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 2, kind: 'pass', seat: 0 });

    await view.unmount();
  });

  it('holds a bot on move as well, which thinks once the menu closes', async () => {
    jest.useFakeTimers();
    const view = await mount();
    await toggleMenu();
    await act(async () => void view.result.current.passTurn());
    expect(view.result.current.gameState?.currentTurnIndex).toBe(1);

    await wait(BOT_THINK_MS * 3);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 2, kind: 'pass', seat: 0 });

    await toggleMenu();
    await wait(BOT_THINK_MS + 100);
    expect(view.result.current.gameState?.lastMove?.seq).toBe(3);

    await view.unmount();
  });

  it('holds the clock while the menu asks "Quit?", until the question is dismissed', async () => {
    jest.useFakeTimers();
    const view = await mount();
    const SPENT = 5;
    await wait(SPENT * 1000 + 100);
    await toggleMenu();
    await act(async () => fireEvent.press(screen.getByLabelText(t('gameSettingsSheet.exit'), hidden)));
    expect(screen.getByTestId('confirm-cancel', hidden)).toBeTruthy();

    await wait(HUMAN_TURN_SECONDS * 1000 * 2);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 1, kind: 'play' });

    await act(async () => fireEvent.press(screen.getByTestId('confirm-cancel', hidden)));
    await wait(100);
    expect(secondsShown(HUMAN_TURN_SECONDS - SPENT)).toBeTruthy();

    await view.unmount();
  });

  it("resumes a bot's think where the menu stopped it, rather than starting it over", async () => {
    jest.useFakeTimers();
    const view = await mount();
    await act(async () => void view.result.current.passTurn());
    const SPENT = 800;
    await wait(SPENT);
    await toggleMenu();
    await wait(BOT_THINK_MS * 3);
    await toggleMenu();

    await wait(BOT_THINK_MS - SPENT - 100);
    expect(view.result.current.gameState?.lastMove?.seq).toBe(2);
    await wait(200);
    expect(view.result.current.gameState?.lastMove?.seq).toBe(3);

    await view.unmount();
  });
});

describe('an offline table the player has left for another app or tab', () => {
  const was = AppState.currentState;
  afterEach(() => {
    AppState.currentState = was;
    jest.useRealTimers();
  });

  it.each(['background', 'inactive'] as const)('holds the turn clock while the app is %s, and gives back the time that was left', async (away) => {
    jest.useFakeTimers();
    const view = await mount();
    const SPENT = 5;
    await wait(SPENT * 1000 + 100);

    await moveApp(away);
    await wait(HUMAN_TURN_SECONDS * 1000 * 2);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 1, kind: 'play' });

    await moveApp('active');
    await wait(100);
    expect(secondsShown(HUMAN_TURN_SECONDS - SPENT)).toBeTruthy();
    await wait((HUMAN_TURN_SECONDS - SPENT) * 1000);
    expect(view.result.current.gameState?.lastMove).toMatchObject({ seq: 2, kind: 'pass', seat: 0 });

    await view.unmount();
  });

  it('holds a bot on move as well, which thinks on at the return', async () => {
    jest.useFakeTimers();
    const view = await mount();
    await act(async () => void view.result.current.passTurn());
    await moveApp('background');
    await wait(BOT_THINK_MS * 3);
    expect(view.result.current.gameState?.lastMove?.seq).toBe(2);

    await moveApp('active');
    await wait(BOT_THINK_MS + 100);
    expect(view.result.current.gameState?.lastMove?.seq).toBe(3);

    await view.unmount();
  });
});
