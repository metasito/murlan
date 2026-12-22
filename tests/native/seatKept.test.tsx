// tests/native/seatKept.test.tsx — a seat held here is given up only on the player's own yes,
// whatever opened the other room: a code, an invite, a watch, a new room or quick match.
import { beforeEach, describe, it, expect, jest } from '@jest/globals';
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderApp } from './harness/renderApp';
import { room, roundOver, wire } from './harness/wire';
import { seat, state } from '../support/game';
import { useOnlineGame } from './onlineSurface';
import type { FakeSocket } from './mocks/socketIo';
import { ACTIVE_ROOM_KEY } from '@/lib/storageKeys';
import { en } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn(), navigate: jest.fn() },
}));

const { SeatElsewhereDialog } = require('@/components/SeatElsewhereDialog') as { SeatElsewhereDialog: React.ComponentType };
const OnlineLobbyScreen = (require('@/app/(online)/index') as { default: React.ComponentType }).default;

let live: FakeSocket;
let game: ReturnType<typeof useOnlineGame>;

function Surface({ lobby }: { lobby: boolean }) {
  const online = useOnlineGame();
  React.useEffect(() => {
    game = online;
  }, [online]);
  return (
    <>
      {lobby ? <OnlineLobbyScreen /> : null}
      <SeatElsewhereDialog />
    </>
  );
}

const dealt = state({ players: [seat(0), seat(1)] });
const boot = async (lobby = false) => {
  const view = await renderApp(<Surface lobby={lobby} />, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  live = view.socket();
};
const sit = async () => {
  await live.deliver('room:state', room({ roomId: 'MINE', code: 'MINE23', status: 'in_progress' }));
  await live.deliver('game:state', wire(dealt, 0, { roomId: 'MINE' }), () => {});
  live.reset();
};
const wait = async () => {
  await live.deliver('room:state', room({ roomId: 'MINE', code: 'MINE23' }));
  live.reset();
};
const press = (testID: string) => act(async () => void fireEvent.press(screen.getByTestId(testID)));
const shows = (key: keyof typeof en) => screen.queryAllByText(en[key]).length > 0;
const sent = () => live.sent.map((e) => e.event);

const WAYS: [string, string, () => unknown][] = [
  ['a code', 'room:join', () => game.joinRoom('OTHER2')],
  ['a watch', 'room:spectate', () => game.spectateRoom('OTHER2')],
  ['a new room', 'room:create', () => game.createRoom('free_for_all', 4)],
  ['quick match', 'room:quickmatch', () => game.quickmatch(4, 'free_for_all')],
];

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('a seat in a running match', () => {
  it.each(WAYS)('is asked about before %s, and a no changes nothing', async (_way, _event, ask) => {
    await boot();
    await sit();
    const { entrySource } = game;
    await act(async () => void ask());
    expect(live.sent).toEqual([]);
    expect(shows('onlineGame.quitConfirmTitle')).toBe(true);

    await press('confirm-cancel');
    expect(live.sent).toEqual([]);
    expect(shows('onlineGame.quitConfirmTitle')).toBe(false);
    expect(game).toMatchObject({ hasGame: true, isSpectator: false, entrySource, room: { roomId: 'MINE' } });
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('MINE');
  });

  it.each(WAYS)('is left on a yes, and only then is %s asked for', async (_way, event, ask) => {
    await boot();
    await sit();
    await act(async () => void ask());
    await press('confirm-accept');
    expect(sent()).toEqual(['room:leave']);
    expect(live.sentAs('room:leave')).toEqual([expect.objectContaining({ roomId: 'MINE' })]);
    expect(game.hasGame).toBe(false);
    await act(async () => live.acks.at(-1)!.answer({ ok: true }));
    expect(sent()).toEqual(['room:leave', event]);
  });

  it('is not asked about by its own code', async () => {
    await boot();
    await sit();
    await act(async () => void game.joinRoom('MINE23'));
    expect(shows('onlineGame.quitConfirmTitle')).toBe(false);
    expect(sent()).toEqual(['room:join']);
  });

  it('that arrives after a watch was asked for outlives its refusal', async () => {
    await boot();
    await act(async () => game.spectateRoom('OTHER2'));
    await sit();
    await live.deliver('room:error', { code: 'GAME_NOT_FOUND', message: 'Game not found' });
    expect(game).toMatchObject({ hasGame: true, isSpectator: false, room: { roomId: 'MINE' } });
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('MINE');
  });

  it('gives way unasked once the match is over, and nothing of its table is left', async () => {
    await boot();
    await sit();
    await live.deliver('game:round_over', roundOver(dealt, {}, { matchOver: true, matchContinues: false }));
    await act(async () => void game.joinRoom('OTHER2'));
    expect(sent()).toEqual(['room:join']);
    expect(game.hasGame).toBe(true);
    await live.deliver('room:state', room({ roomId: 'NEXT', code: 'OTHER2' }));
    expect(game).toMatchObject({ hasGame: false, matchState: { over: false }, room: { roomId: 'NEXT' } });
  });
});

describe('a seat in a waiting room', () => {
  it('is asked about in its own words, and kept until the new seat is certain', async () => {
    await boot();
    await wait();
    await act(async () => void game.joinRoom('OTHER2'));
    expect(live.sent).toEqual([]);
    expect(shows('room.leaveConfirmBody')).toBe(true);
    await press('confirm-accept');
    expect(sent()).toEqual(['room:join']);
    expect(game.room?.roomId).toBe('MINE');
    await live.deliver('room:error', { code: 'ROOM_FULL', message: 'full' });
    expect(game.room?.roomId).toBe('MINE');
  });

  it('is left before another table is watched, which claims no seat to give it up', async () => {
    await boot();
    await wait();
    await act(async () => game.spectateRoom('OTHER2'));
    await press('confirm-accept');
    expect(sent()).toEqual(['room:leave']);
    await act(async () => live.acks.at(-1)!.answer({ ok: true }));
    expect(sent()).toEqual(['room:leave', 'room:spectate']);
  });
});

describe('an invite that arrives', () => {
  const invite = () => live.deliver('friend:invite', { from: 'Besi', roomCode: 'OTHER2' });

  it('opens nothing over a table, and is asked about once the lobby is all there is', async () => {
    await boot(true);
    await sit();
    await invite();
    expect(shows('onlineLobby.roomCodeCardTitle')).toBe(false);
    await act(async () => game.leaveRoom());
    expect(shows('onlineLobby.roomCodeCardTitle')).toBe(true);
  });
});
