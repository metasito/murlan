// tests/native/lobbyReplaceSaved.test.tsx — Start never replaces a resumable
// offline match without asking.
import { beforeEach, describe, it, expect, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { decodeOfflineSave, OFFLINE_SAVE_KEY } from '@/lib/offlineSave';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { en as locale } from '@/locales/en';
import { setWindow } from './harness/env';
import { useGameTable } from '@/context/GameContext';
import { aThreePlayed, state } from '../support/game';
import { offlineSave, renderAppHook } from './harness/renderApp';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
  useLocalSearchParams: () => ({ mode: 'bot' }),
}));

/** Set, a room stands for its table: what would open it waits here. */
let mockStanding: (() => void)[] | null = null;
jest.mock('@/components/rooms/flightPlan', () => ({
  ...jest.requireActual<object>('@/components/rooms/flightPlan'),
  toTable: (open: () => void) => (mockStanding ? mockStanding.push(open) : open()),
}));

import { router } from 'expo-router';
import LobbyScreen from '@/app/lobby';

const SAVED = state({ openingCard: null, playedRanks: aThreePlayed() });

/** The lobby, with `SAVED` on the device if `saved`; `result.current` is the table the offline game holds. */
const show = async (saved = false) => {
  await setWindow({ width: 390, height: 844 });
  return renderAppHook(() => useGameTable().gameState, {
    saved: saved ? offlineSave(SAVED) : undefined,
    wrap: (probe) => (
      <>
        {probe}
        <LobbyScreen />
      </>
    ),
  });
};

const start = () => fireEvent.press(screen.getAllByLabelText(locale['lobby.start'])[0]);

describe('Start in the lobby', () => {
  beforeEach(() => void jest.mocked(router.replace).mockClear());
  it('deals straight away when nothing is saved', async () => {
    const view = await show();
    await start();
    expect(view.result.current).not.toBeNull();
    expect(screen.queryByText(locale['lobby.replaceSavedTitle'])).toBeNull();
    await view.unmount();
  });

  it('asks before replacing a saved match, and Cancel changes nothing', async () => {
    const view = await show(true);
    await start();
    expect(screen.getByText(locale['lobby.replaceSavedTitle'])).toBeTruthy();
    expect(view.result.current).toBeNull();

    await fireEvent.press(screen.getByTestId('confirm-cancel'));
    expect(view.result.current).toBeNull();
    expect(decodeOfflineSave(await AsyncStorage.getItem(OFFLINE_SAVE_KEY))).toMatchObject({ kind: 'ok', save: { gameState: SAVED } });
    expect(screen.queryByText(locale['lobby.replaceSavedTitle'])).toBeNull();
    await view.unmount();
  });

  it('deals once Replace is confirmed', async () => {
    const view = await show(true);
    await start();
    const accept = screen.getByTestId('confirm-accept');
    // Both of a double tap land before the question is off the screen.
    await act(async () => {
      void fireEvent.press(accept);
      void fireEvent.press(accept);
    });
    expect(jest.mocked(router.replace)).toHaveBeenCalledTimes(1);
    expect(view.result.current).not.toBeNull();
    expect(view.result.current).not.toEqual(SAVED);
    await view.unmount();
  });

  it('deals nothing once Back was pressed while the room stood for its table', async () => {
    mockStanding = [];
    const view = await show();
    await start();
    await fireEvent.press(screen.getAllByLabelText(locale['common.back'])[0]);
    await act(async () => mockStanding!.forEach((open) => open()));
    expect(mockStanding).toHaveLength(1);
    expect(view.result.current).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
    mockStanding = null;
    await view.unmount();
  });
});
