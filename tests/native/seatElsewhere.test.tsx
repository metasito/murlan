// tests/native/seatElsewhere.test.tsx — a new seat refused because the account still holds one in a
// running match offers that table back, or leaving it, and never picks either by itself.
import { beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderApp } from './harness/renderApp';
import { room, wire } from './harness/wire';
import { seat, state } from '../support/game';
import { useOnlineGame } from './onlineSurface';
import type { FakeSocket } from './mocks/socketIo';
import { ACTIVE_ROOM_KEY } from '@/lib/storageKeys';
import { en } from '@/locales/en';

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn(), navigate: (to: string) => mockNavigate(to) },
}));

const { SeatElsewhereDialog } = require('@/components/SeatElsewhereDialog') as { SeatElsewhereDialog: React.ComponentType };

let live: FakeSocket;
let game: ReturnType<typeof useOnlineGame>;

function Surface() {
  const online = useOnlineGame();
  React.useEffect(() => {
    game = online;
  }, [online]);
  return <SeatElsewhereDialog />;
}

const REFUSAL = { code: 'SEATED_ELSEWHERE', params: { roomId: 'LIVE', roomCode: 'LIVE01' }, message: 'seated' };
const sent = (event: string) => live.sent.filter((e) => e.event === event).map((e) => e.args[0]);
const press = (testID: string) => act(async () => void fireEvent.press(screen.getByTestId(testID)));

const refused = async (ask: () => unknown = () => game.createRoom('free_for_all', 4)) => {
  const view = await renderApp(<Surface />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  live = view.socket();
  await act(async () => void ask());
  await live.deliver('room:error', REFUSAL);
  expect(screen.queryByText(en['onlineGame.seatElsewhereTitle'])).not.toBeNull();
  live.reset();
};

beforeEach(async () => {
  mockNavigate.mockClear();
  await AsyncStorage.clear();
});

describe('a seat refused for one held in a running match', () => {
  it('goes back to that table, and asks for nothing else', async () => {
    await refused();
    await press('confirm-accept');
    expect(sent('game:rejoin')).toEqual([expect.objectContaining({ roomId: 'LIVE' })]);
    expect(sent('room:leave')).toEqual([]);
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('LIVE');
    expect(screen.queryByText(en['onlineGame.seatElsewhereTitle'])).toBeNull();
  });

  it('leaves that table only once asked twice, then takes the seat it wanted', async () => {
    await refused();
    await press('confirm-alternative');
    expect(live.sent).toEqual([]);
    expect(screen.queryByText(en['onlineGame.quitConfirmTitle'])).not.toBeNull();

    await press('confirm-accept');
    expect(sent('room:leave')).toEqual([expect.objectContaining({ roomId: 'LIVE' })]);
    expect(sent('room:create')).toEqual([]);
    await act(async () => live.acks.at(-1)!.answer({ ok: true }));
    expect(sent('room:create')).toEqual([expect.objectContaining({ gameMode: 'free_for_all', maxPlayers: 4 })]);
  });

  it('put away, leaves both the seat and the request alone', async () => {
    await refused(() => game.joinRoom('ABCDEF'));
    await press('confirm-cancel');
    expect(live.sent).toEqual([]);
    expect(screen.queryByText(en['onlineGame.seatElsewhereTitle'])).toBeNull();
  });

  it.each([
    ['its room until the table has arrived', false, '/(online)/room'],
    ['its table', true, '/(online)/game'],
  ])('already held, shows %s', async (_what, dealt, path) => {
    await refused();
    await live.deliver('room:state', room({ roomId: 'LIVE', code: 'LIVE01', status: 'in_progress' }));
    if (dealt) await live.deliver('game:state', wire(state({ players: [seat(0), seat(1)] }), 0, { roomId: 'LIVE' }), () => {});
    await press('confirm-accept');
    expect(mockNavigate).toHaveBeenCalledWith(path);
  });
});
