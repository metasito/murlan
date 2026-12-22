// tests/native/playOutWatchdog.test.tsx — a throw whose frames never run still lets the bots play the round out, and says so.
import { it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import React from 'react';
import { act, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('@/components/table/pile', () => ({
  ...jest.requireActual<object>('@/components/table/pile'),
  __esModule: true,
  PileLayer: () => null,
}));
jest.mock('@/lib/errorReporting', () => ({
  ...jest.requireActual<object>('@/lib/errorReporting'),
  __esModule: true,
  reportError: jest.fn(() => true),
}));

import { GameTable } from '@/components/GameTable';
import { reportError } from '@/lib/errorReporting';
import { GATE_WATCHDOG_MS } from '@/lib/timeline/gateWatchdog';
import { buildCombination, type Card } from '@/lib/game/gameEngine';
import { aThreePlayed, state } from '../support/game';

const card = (rank: Card['rank']): Card => ({ id: `${rank}_spades`, rank, suit: 'spades', isJoker: false });
const before = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [card('5')], type: 'bot' },
    { id: 'player_2', name: 'Besnik', hand: [card('6')], type: 'bot' },
  ],
  lastPlayedCombination: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 1, kind: 'pass', seat: 1, closedTrick: true },
});
const thrown = { ...before, lastPlayedCombination: buildCombination([card('9')]), lastPlayedBy: 1, lastMove: { seq: 2, kind: 'play' as const, seat: 1 } };

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(reportError).mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('reports the throw landed once the gate watchdog has passed, and reports the landing gate', async () => {
  const heard = jest.fn();
  const table = (gameState: typeof before) => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 844, height: 390 }, insets: { top: 0, left: 47, right: 34, bottom: 0 } }}>
      <GameTable gameState={gameState} viewerSeat={0} onPlay={() => {}} onPass={() => {}} onQuit={() => {}} onExchangeGive={() => {}} onPlayOutThrow={heard} />
    </SafeAreaProvider>
  );
  const view = await render(table(before));
  await act(async () => void view.rerender(table(thrown)));
  await act(async () => void jest.advanceTimersByTime(GATE_WATCHDOG_MS - 500));
  expect(heard).toHaveBeenLastCalledWith(true);
  expect(reportError).not.toHaveBeenCalled();

  await act(async () => void jest.advanceTimersByTime(600));
  expect(heard).toHaveBeenLastCalledWith(false);
  expect(jest.mocked(reportError).mock.calls.map(([e]) => (e as Error).message)).toEqual(['table gate forced: landing']);
  await view.unmount();
});
