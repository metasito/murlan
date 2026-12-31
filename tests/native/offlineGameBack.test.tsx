// tests/native/offlineGameBack.test.tsx — the system's back at an offline table goes home the way the key does, up through the room,
// and keeps the match: nobody was asked whether to give it up.
import { afterEach, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { act } from '@testing-library/react-native';
import { router } from 'expo-router';
import { standTable } from '@/components/table/leftTable';
import { useGameTable } from '@/context/GameContext';
import { WATCHED_ROOM_KEY } from '@/lib/storageKeys';
import { aThreePlayed, state } from '../support/game';
import { offlineSave, renderAppHook } from './harness/renderApp';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), dismissTo: jest.fn(), push: jest.fn(), back: jest.fn() },
}));
const mockBrowserBack: { onBack: (() => void) | null } = { onBack: null };
jest.mock('@/lib/browserBack', () => ({
  useBrowserBackGuard: (active: boolean, onBack: () => void) => {
    mockBrowserBack.onBack = active ? onBack : null;
  },
}));
jest.mock('@/components/GameTable', () => ({ GameTable: () => null }));

const GameScreen = (require('@/app/game') as { default: React.ComponentType }).default;

const TABLE = state({
  players: [
    { id: 'player_0', name: 'Ana', hand: [{ id: '4_clubs', suit: 'clubs', rank: '4', isJoker: false }], type: 'human' },
    { id: 'player_1', name: 'Luan', hand: [{ id: '6_clubs', suit: 'clubs', rank: '6', isJoker: false }], type: 'bot' },
  ],
  currentTurnIndex: 0,
  gameMode: 'free_for_all',
  playedRanks: aThreePlayed(),
});

let gone = () => {};
afterEach(() => gone());

it('leaves by the table’s own way up, for home, with the match kept', async () => {
  const ways: (() => void)[] = [];
  gone = standTable((leave) => void ways.push(leave));
  const view = await renderAppHook(() => useGameTable().gameState, {
    offline: offlineSave(TABLE),
    wrap: (probe) => (
      <>
        {probe}
        <GameScreen />
      </>
    ),
  });
  expect(mockBrowserBack.onBack).not.toBeNull();
  await act(async () => mockBrowserBack.onBack!());
  expect(ways).toHaveLength(1);
  expect(router.dismissTo).not.toHaveBeenCalled();
  await act(async () => ways[0]());
  expect(router.dismissTo).toHaveBeenCalledWith('/');
  expect(router.dismissTo).toHaveBeenCalledTimes(1);
  expect(view.result.current).not.toBeNull();
  await view.unmount();
});

it('forgets a table that was only watched, so this address loaded again does not go back to it', async () => {
  await AsyncStorage.setItem(WATCHED_ROOM_KEY, 'ABCDEF');
  const view = await renderAppHook(() => useGameTable().gameState, { offline: offlineSave(TABLE), wrap: (probe) => (<>{probe}<GameScreen /></>) });
  expect(await AsyncStorage.getItem(WATCHED_ROOM_KEY)).toBeNull();
  await view.unmount();
});
