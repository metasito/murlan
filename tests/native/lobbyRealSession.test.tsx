// tests/native/lobbyRealSession.test.tsx — the lobby against the real GameContext:
// Start never replaces a saved match unasked, however early it is pressed.
import { describe, it, expect, afterEach, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useGameSession, useGameTable } from '@/context/GameContext';
import { OFFLINE_SAVE_KEY } from '@/lib/offlineSave';
import { setLocale } from '@/lib/i18n';
import { en as locale } from '@/locales/en';
import { it as it_ } from '@/locales/it';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';

const mockReplace = jest.fn();
let mockMode = 'bot';
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: (...a: unknown[]) => mockReplace(...a) },
  useLocalSearchParams: () => ({ mode: mockMode }),
}));

import LobbyScreen from '@/app/lobby';


const SEED = [
  { name: 'Ana', type: 'human' as const },
  { name: 'Luan', type: 'bot' as const, personality: 'luan' as const },
];

function Seed() {
  const { setupGame } = useGameSession();
  return <Text testID="seed" onPress={() => setupGame(SEED, 'free_for_all')}>seed</Text>;
}

function Probe() {
  const { hasSavedGame, resumeGame } = useGameSession();
  const { gameState } = useGameTable();
  return (
    <>
      <Text testID="saved">{String(hasSavedGame)}</Text>
      <Text testID="live">{gameState ? gameState.players.map((p) => p.name).join('|') : 'none'}</Text>
      <Text testID="resume" onPress={() => resumeGame()}>resume</Text>
    </>
  );
}

const mount = async (ui: React.ReactElement) => {
  await setWindow({ width: 390, height: 844 });
  return renderApp(ui);
};

/** Holds the read of the saved match, and only that read, until `land` answers it. */
function holdSavedMatchRead() {
  const getItem = AsyncStorage.getItem as unknown as jest.Mock<(key: string) => Promise<string | null>>;
  const real = getItem.getMockImplementation()!;
  restoreGetItem = () => getItem.mockImplementation(real);
  const held = { land: (_raw: string | null) => {} };
  let holding = true;
  getItem.mockImplementation((key) => {
    if (key !== OFFLINE_SAVE_KEY || !holding) return real(key);
    holding = false;
    return new Promise((resolve) => (held.land = resolve));
  });
  return held;
}
let restoreGetItem = () => {};
afterEach(() => {
  restoreGetItem();
  restoreGetItem = () => {};
});

/** Leaves the match from a first launch in storage, as a killed app would. */
async function storeOldMatch(): Promise<string> {
  const first = await mount(<Seed />);
  await fireEvent.press(screen.getByTestId('seed'));
  await waitFor(async () => expect(await AsyncStorage.getItem(OFFLINE_SAVE_KEY)).not.toBeNull());
  await act(async () => { first.unmount(); });
  return (await AsyncStorage.getItem(OFFLINE_SAVE_KEY)) as string;
}

const start = () => fireEvent.press(screen.getAllByLabelText(locale['lobby.start'])[0]);

beforeEach(async () => {
  await AsyncStorage.clear();
  mockReplace.mockClear();
  mockMode = 'bot';
});

describe('Start in the lobby, against the real session', () => {
  it('Cancel leaves the saved match resumable and untouched', async () => {
    const old = await storeOldMatch();
    const view = await mount(<><LobbyScreen /><Probe /></>);
    await waitFor(() => expect(screen.getByTestId('saved').props.children).toBe('true'));

    await start();
    await fireEvent.press(screen.getByTestId('confirm-cancel'));

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('saved').props.children).toBe('true');
    expect(await AsyncStorage.getItem(OFFLINE_SAVE_KEY)).toBe(old);
    await view.unmount();
  });

  it('Replace deals a new match and the old one is not offered back', async () => {
    const old = await storeOldMatch();
    const view = await mount(<><LobbyScreen /><Probe /></>);
    await waitFor(() => expect(screen.getByTestId('saved').props.children).toBe('true'));

    await start();
    await fireEvent.press(screen.getByTestId('confirm-accept'));

    expect(mockReplace).toHaveBeenCalledWith('/game', { inTransition: true });
    await waitFor(async () => {
      const stored = await AsyncStorage.getItem(OFFLINE_SAVE_KEY);
      expect(stored).not.toBeNull();
      expect(stored).not.toBe(old);
    });
    // The table now holds the lobby's players, not the seeded match.
    expect(screen.getByTestId('live').props.children).not.toBe('none');
    expect(screen.getByTestId('live').props.children).not.toContain('Ana|Luan');
    await view.unmount();
  });

  it('pressed again while its table opens, deals nothing more and asks nothing about the match it has just dealt', async () => {
    const view = await mount(<><LobbyScreen /><Probe /></>);
    await start();
    await waitFor(() => expect(screen.getByTestId('saved').props.children).toBe('true'));
    await start();
    expect(screen.queryByText(locale['lobby.replaceSavedTitle'])).toBeNull();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('cannot be pressed before the stored match has been read', async () => {
    const old = await storeOldMatch();
    const read = holdSavedMatchRead();
    const view = await mount(<LobbyScreen />);

    await start();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.queryByText(locale['lobby.replaceSavedTitle'])).toBeNull();

    await act(async () => read.land(old));
    await start();
    expect(screen.getByText(locale['lobby.replaceSavedTitle'])).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    await view.unmount();
  });

  it('takes one start only, though the room stands on while the table is made', async () => {
    await mount(<LobbyScreen />);
    await waitFor(() => expect(screen.getAllByLabelText(locale['lobby.start'])[0]).toBeEnabled());
    await start();
    await start();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(locale['lobby.replaceSavedTitle'])).toBeNull();
  });
});

describe('who sits at the table of the lobby', () => {
  const HIDDEN = { includeHiddenElements: true };
  it('has names of one line each on the smallest phone lying down, told apart by their number', async () => {
    mockMode = 'local';
    await act(async () => setLocale('it'));
    const view = await mount(<LobbyScreen />);
    await setWindow({ width: 568, height: 320, scale: 2, fontScale: 1 });
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(`^${it_['quickmatch.mode4FreeLabel']}`) }));
    const names = [1, 2, 3, 4].flatMap((n) => screen.queryAllByText(it_['lobby.playerName'].replace('{{n}}', String(n)), HIDDEN));
    expect(names).toHaveLength(4);
    expect(names.map((name) => name.props.numberOfLines)).toEqual([1, 1, 1, 1]);
    await act(async () => setLocale('en'));
    await act(async () => { view.unmount(); });
  });

  it('has names of one size in teams, the short one of the player too', async () => {
    mockMode = 'local';
    await act(async () => setLocale('it'));
    await setWindow({ width: 667, height: 375, scale: 2, fontScale: 1 });
    const view = await renderApp(<LobbyScreen />, { user: { id: 'u1', username: 'Arta' } });
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(`^${it_['quickmatch.mode2v2Label']}`) }));
    const names = ['Arta', ...[2, 3, 4].map((n) => it_['lobby.playerName'].replace('{{n}}', String(n)))];
    const sizes = names.map((name) => StyleSheet.flatten(screen.getByText(name, HIDDEN).props.style).fontSize);
    expect(new Set(sizes).size).toBe(1);
    await act(async () => setLocale('en'));
    await act(async () => { view.unmount(); });
  });
});
