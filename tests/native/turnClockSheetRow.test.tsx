// tests/native/turnClockSheetRow.test.tsx — the table's settings sheet offers the turn clock at an
// offline table, where it is the player's own, and not at an online one, where the server keeps it.
import { describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { buildCombination, type Card, type GameState } from '@/lib/game/gameEngine';
import { useGameTable } from '@/context/GameContext';
import { useTableChoices } from '@/context/SettingsContext';
import { aThreePlayed, state } from '../support/game';
import { offlineSave, renderApp, renderAppHook } from './harness/renderApp';
import { wire } from './harness/wire';
import { t } from '@/lib/i18n';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));

import GameScreen from '@/app/game';
const OnlineGameScreen = (require('@/app/(online)/game') as { default: React.ComponentType }).default;

const c = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
const FOLLOWING: GameState = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [c('6'), c('7')], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [c('8'), c('9')], type: 'human' },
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

const hidden = { includeHiddenElements: true };
const openSheet = async () => {
  await act(async () => fireEvent.press(screen.getByLabelText(t('gameTable.settingsA11yLabel'), hidden)));
  expect(screen.getByTestId('settings-sheet', hidden)).toBeTruthy();
};
const clockRow = () => screen.queryByLabelText(t('settings.turnClockA11yLabel'), hidden);

function ClockProbe() {
  return <Text>{`clock:${useTableChoices().offlineClock}`}</Text>;
}
const clockIs = (clock: string) => expect(screen.getByText(`clock:${clock}`, hidden)).toBeTruthy();

describe('the turn clock in the table settings sheet', () => {
  it('is offered at an offline table, and sets the clock that table keeps', async () => {
    const view = await renderAppHook(useGameTable, {
      offline: offlineSave(FOLLOWING),
      wrap: (probe) => (
        <SafeAreaProvider initialMetrics={METRICS}>
          {probe}
          <ClockProbe />
          <GameScreen />
        </SafeAreaProvider>
      ),
    });
    await openSheet();
    const row = clockRow();
    expect(row).toBeTruthy();
    await act(async () => fireEvent.press(within(row!).getByLabelText(t('settings.turnClockOff'), hidden)));
    clockIs('off');
    await act(async () => fireEvent.press(within(row!).getByLabelText(new RegExp(`^${t('settings.turnClockStandard')}`), hidden)));
    clockIs('standard');
    const times = within(row!).getAllByText(/^\d+ s$/, hidden).map((n) => n.children.join(''));
    expect(times.length).toBeGreaterThan(1);
    for (const time of times) expect(time).not.toContain(' ');
    await view.unmount();
  });

  it('is absent at an online table', async () => {
    const view = await renderApp(
      <SafeAreaProvider initialMetrics={METRICS}>
        <OnlineGameScreen />
      </SafeAreaProvider>,
      { user: { id: 'player_0', username: 'Ana' }, online: true, connected: true }
    );
    await view.socket().deliver('game:state', wire(FOLLOWING, 0), () => {});
    await openSheet();
    expect(clockRow()).toBeNull();
    await view.unmount();
  });
});
