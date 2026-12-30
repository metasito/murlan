// tests/native/matchLengthChoice.test.tsx — the short match is chosen where the match length is:
// the host's format picker in a created room, and the offline lobby.
// Rule: docs/product/GAME-RULES.md § Decisions, "Short match".
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import React from 'react';
import { Text } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setWindow } from './harness/env';
import { renderApp } from './harness/renderApp';
import { room } from './harness/wire';
import { route } from './mocks/http';

import { useGameTable } from '@/context/GameContext';
import { DEFAULT_MATCH_LENGTH, firstTargetFor, MATCH_LENGTHS } from '@/lib/game/gameEngine';
import { en as locale } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ mode: 'bot' }),
}));
jest.mock('expo-router/react-navigation', () => ({ ...jest.requireActual<object>('expo-router/react-navigation'), usePreventRemove: () => {} }));
jest.mock('@/lib/browserBack', () => ({ useBrowserBackGuard: () => {} }));

const RoomScreen = (require('@/app/(online)/room') as { default: React.ComponentType }).default;
const LobbyScreen = (require('@/app/lobby') as { default: React.ComponentType }).default;

const SHORT = new RegExp(`^${locale['lobby.formatShort']}`);

function Match() {
  const { match, gameState } = useGameTable();
  return <Text testID="match">{gameState ? `${match.length}:${match.target}` : 'none'}</Text>;
}

beforeEach(async () => {
  await AsyncStorage.clear();
  await setWindow({ width: 390, height: 844 });
});

describe('the room host', () => {
  it('starts a short match by picking it in the format row', async () => {
    route('GET', '/api/friends', { body: [] });
    const view = await renderApp(<RoomScreen />, { user: { id: 'host', username: 'Ana' }, online: true, connected: true });
    await view.socket().deliver(
      'room:state',
      room({
        code: 'ABCDEF',
        hostUserId: 'host',
        maxPlayers: 2,
        players: [
          { seatIndex: 0, userId: 'host', username: 'Ana' },
          { seatIndex: 1, userId: 'b', username: 'Besi' },
        ],
      })
    );

    await fireEvent.press(screen.getByRole('radio', { name: SHORT }));
    await fireEvent.press(screen.getByRole('button', { name: locale['lobby.start'] }));

    expect(view.socket().sentAs('room:start')).toEqual([expect.objectContaining({ matchLength: 'short' })]);
    await view.unmount();
  });

  const seated = (n: number) =>
    ['host', 'b', 'c'].slice(0, n).map((userId, seatIndex) => ({ seatIndex, userId, username: userId }));
  const matchmade = async (me: string, players: number) => {
    route('GET', '/api/friends', { body: [] });
    const view = await renderApp(<RoomScreen />, { user: { id: me, username: me }, online: true, connected: true });
    await view.socket().deliver(
      'room:state',
      room({ hostUserId: 'host', visibility: 'public', autoStart: true, maxPlayers: 3, players: seated(players) })
    );
    return view;
  };

  it('is offered no format at a table that deals itself, and an early start plays the default', async () => {
    const view = await matchmade('host', 2);
    expect(screen.getByText(locale['room.lookingForPlayers'])).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.queryByRole('button', { name: locale['room.findPlayers'] })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: locale['room.startNow'] }));
    expect(view.socket().sentAs('room:start')).toEqual([expect.objectContaining({ matchLength: DEFAULT_MATCH_LENGTH })]);
    await view.unmount();
  });

  it.each([
    ['the only player at it', 'host', 1, 'room.lookingForPlayers'],
    ['a guest while a seat is free', 'b', 2, 'room.lookingForPlayers'],
    ['a guest once it is full', 'b', 3, 'room.tableFull'],
  ] as const)('is not who a table that deals itself waits for: %s', async (_who, me, players, says) => {
    const view = await matchmade(me, players);
    expect(screen.getByTestId('room-waiting-for').props.children).toBe(locale[says]);
    expect(screen.queryByText(locale['room.waitingForHost'])).toBeNull();
    expect(screen.queryByRole('button', { name: locale['room.waitingForPlayers'] })).toBeNull();
    await view.unmount();
  });
});

/** The key of a table for `n`, each for themselves. */
const tableFor = (n: 2 | 3 | 4) => new RegExp(`^${locale[({ 2: 'quickmatch.mode2Label', 3: 'quickmatch.modeTrioLabel', 4: 'quickmatch.mode4FreeLabel' } as const)[n]]}`);

describe('the offline lobby', () => {
  it('deals a short match, at the short first target for its seats, when short is picked', async () => {
    const view = await renderApp(<><LobbyScreen /><Match /></>);

    await fireEvent.press(screen.getByRole('radio', { name: tableFor(2) }));
    await fireEvent.press(screen.getByRole('radio', { name: SHORT }));
    await fireEvent.press(screen.getAllByLabelText(locale['lobby.start'])[0]);

    expect(screen.getByTestId('match').props.children).toBe(`short:${firstTargetFor(2, 'short')}`);
    await view.unmount();
  });

  it('says on its key what it begins: a round where one round is picked', async () => {
    const view = await renderApp(<LobbyScreen />);
    const begins = (words: string) => screen.queryAllByRole('button', { name: words }).length;
    expect([begins(locale['lobby.start']), begins(locale['lobby.startRound'])]).toEqual([1, 0]);
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(`^${locale['lobby.formatSingle']}`) }));
    expect([begins(locale['lobby.start']), begins(locale['lobby.startRound'])]).toEqual([0, 1]);
    await view.unmount();
  });

  it('names the first target of a short match at every number of players', async () => {
    const view = await renderApp(<LobbyScreen />);
    for (const n of [2, 3, 4] as const) {
      await fireEvent.press(screen.getByRole('radio', { name: tableFor(n) }));
      expect(screen.getByRole('radio', { name: SHORT }).props.accessibilityLabel).toContain(
        locale['lobby.formatMatchSub'].replace('{{target}}', String(firstTargetFor(n, 'short')))
      );
    }
    const lengths = screen.getAllByRole('radio').slice(-MATCH_LENGTHS.length);
    expect(lengths).toHaveLength(MATCH_LENGTHS.length);
    expect(lengths.filter((option) => option.props.accessibilityState.selected)).toHaveLength(1);
    await view.unmount();
  });

  it('has one choice for how many sit there and whether they are two and two', async () => {
    const view = await renderApp(<LobbyScreen />);
    const two = screen.getByRole('radio', { name: tableFor(2) });
    const teams = screen.getByRole('radio', { name: new RegExp(`^${locale['quickmatch.mode2v2Label']}`) });
    await fireEvent.press(two);
    await fireEvent.press(teams);
    expect(teams).toBeSelected();
    expect(screen.getByRole('radio', { name: tableFor(4) })).not.toBeSelected();
    expect(screen.getAllByTestId('room-place')).toHaveLength(4);
    await fireEvent.press(two);
    expect(teams).not.toBeSelected();
    expect(two).toBeSelected();
    await view.unmount();
  });
});
