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
import { useInvites } from '@/context/SocketContext';
import { useOnlineRouting } from '@/context/useOnlineRouting';
import { route } from './mocks/http';
import type { FakeSocket } from './mocks/socketIo';
import { ACTIVE_ROOM_KEY } from '@/lib/storageKeys';
import { en } from '@/locales/en';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() },
  useSegments: () => ['(online)', 'game'],
}));

const { SeatElsewhereDialog } = require('@/components/SeatElsewhereDialog') as { SeatElsewhereDialog: React.ComponentType };
const OnlineLobbyScreen = (require('@/app/(online)/index') as { default: React.ComponentType }).default;

let live: FakeSocket;
let game: ReturnType<typeof useOnlineGame>;
let invites: ReturnType<typeof useInvites>;

function Surface({ lobby }: { lobby: boolean }) {
  const online = useOnlineGame();
  const invited = useInvites();
  useOnlineRouting();
  React.useEffect(() => {
    game = online;
    invites = invited;
  }, [online, invited]);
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
const stateOf = (roomId: string, viewer: number | null, seq: number) =>
  live.deliver('game:state', wire(dealt, viewer, { roomId, epoch: 1, seq }), () => {});
const answer = (reply: { ok: boolean; code?: string }) => act(async () => live.acks.at(-1)!.answer(reply));
const reconnect = async () => {
  live.reset();
  await act(async () => live.drop('transport close'));
  await act(async () => live.open());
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
  const typed = () => screen.getByLabelText(en['onlineLobby.roomCodeA11yLabel']).props.value;
  const invite = () => live.deliver('friend:invite', { from: 'Besi', roomCode: 'OTHER2' });

  it('opens nothing over a table, and is asked about once the lobby is all there is', async () => {
    await boot(true);
    await sit();
    await invite();
    expect(typed()).toBe('');
    await act(async () => game.leaveRoom());
    expect(typed()).toBe('OTHER2');
  });

  it('stays in the list through a no, and goes once its join is sent', async () => {
    route('GET', '/api/friends/invites', { body: [{ fromUsername: 'Besi', roomCode: 'OTHER2' }] });
    await boot();
    await sit();
    await invite();
    const listed = () => invites.invites.map((i) => i.roomCode);
    await act(async () => invites.accept('OTHER2'));
    await press('confirm-cancel');
    expect(invites.accepted).toBeNull();
    expect(listed()).toEqual(['OTHER2']);

    await act(async () => invites.accept('OTHER2'));
    await press('confirm-accept');
    await answer({ ok: true });
    expect(sent()).toEqual(['room:leave', 'room:join']);
    expect(listed()).toEqual([]);
  });
});

describe('a table that was left', () => {
  const roomMine = () => live.deliver('room:state', room({ roomId: 'MINE', code: 'MINE23', status: 'in_progress' }));
  const seated = async () => {
    await boot();
    await roomMine();
    await stateOf('MINE', 0, 1);
    live.reset();
  };
  const LEAVES: [string, () => Promise<unknown>][] = [
    ['on its own', () => act(async () => game.leaveRoom())],
    ['for another', async () => {
      await act(async () => void game.joinRoom('OTHER2'));
      await press('confirm-accept');
    }],
  ];

  it.each(LEAVES)('%s is not brought back by what was already on its way', async (_how, leave) => {
    await seated();
    await leave();
    await stateOf('MINE', 0, 2);
    await live.deliver('game:turn_deadline', { roomId: 'MINE', epoch: 1, seq: 2, turnDeadlineMs: 99, turnRemainingMs: 9 });
    await roomMine();
    expect(game).toMatchObject({ hasGame: false, room: null, turnRemainingMs: 0 });
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBeNull();
  });

  it('comes back when it is asked for by its code', async () => {
    await seated();
    await act(async () => game.leaveRoom());
    await act(async () => void game.joinRoom('OTHER2'));
    await live.deliver('room:error', { code: 'ROOM_FULL', message: 'full' });
    await stateOf('MINE', 0, 2);
    expect(game.hasGame).toBe(false);
    await act(async () => void game.joinRoom('MINE23'));
    await stateOf('MINE', 0, 2);
    await roomMine();
    expect(game).toMatchObject({ hasGame: true, isSpectator: false, room: { roomId: 'MINE' } });
  });

  it('comes back when the server names it as the seat in the way, and it is returned to', async () => {
    await seated();
    await act(async () => game.leaveRoom());
    await act(async () => void game.joinRoom('OTHER2'));
    await live.deliver('room:error', { code: 'SEATED_ELSEWHERE', message: 'x', params: { roomId: 'MINE', roomCode: 'MINE23' } });
    await act(async () => game.returnToSeat());
    expect(live.sentAs('game:rejoin')).toEqual([expect.objectContaining({ roomId: 'MINE' })]);
    await stateOf('MINE', 0, 2);
    expect(game.hasGame).toBe(true);
  });

  it('comes back when quick match picks it', async () => {
    await boot();
    await wait();
    await act(async () => game.leaveRoom());
    await act(async () => void game.quickmatch(4, 'free_for_all'));
    await live.deliver('room:state', room({ roomId: 'MINE', code: 'MINE23' }));
    expect(game.room?.roomId).toBe('MINE');
  });

  it('is not what a table still held is: one restored under a new owner is taken up', async () => {
    await seated();
    await reconnect();
    await live.deliver('game:state', wire(dealt, 0, { roomId: 'MINE', epoch: 2, seq: 1 }), () => {});
    expect(game).toMatchObject({ hasGame: true, gameState: { epoch: 2 } });
  });
});

describe('a table being watched', () => {
  const watch = async () => {
    await boot();
    await act(async () => game.spectateRoom('WATCH2'));
    await stateOf('W', null, 1);
    await answer({ ok: true });
    live.reset();
  };
  const watching = { hasGame: true, isSpectator: true, gameState: { roomId: 'W' } };

  it.each([
    ['a join', () => game.joinRoom('OTHER2'), 'ROOM_FULL'],
    ['another watch', () => game.spectateRoom('OTHER2'), 'GAME_NOT_FOUND'],
  ])('outlives the refusal of %s, and is asked for again after a drop', async (_what, ask, code) => {
    await watch();
    await act(async () => void ask());
    await live.deliver('room:error', { code, message: 'x' });
    await answer({ ok: false, code });
    expect(game).toMatchObject(watching);
    await reconnect();
    expect(live.sentAs('room:spectate')).toEqual([expect.objectContaining({ code: 'WATCH2' })]);
    await answer({ ok: true });
    await act(async () => void game.joinRoom('OTHER2'));
    await live.deliver('room:error', { code: 'ROOM_FULL', message: 'full' });
    expect(game).toMatchObject(watching);
  });

  it('goes when it is itself refused after a drop', async () => {
    await watch();
    await reconnect();
    await live.deliver('room:error', { code: 'GAME_NOT_FOUND', message: 'x' });
    expect(game).toMatchObject({ hasGame: false, isSpectator: false });
  });

  it('gives way to the next one watched, which is then the one asked for', async () => {
    await watch();
    await act(async () => game.spectateRoom('OTHER2'));
    await stateOf('W', null, 2);
    await stateOf('X', null, 1);
    await stateOf('W', null, 3);
    expect(game).toMatchObject({ isSpectator: true, gameState: { roomId: 'X' } });
    await reconnect();
    expect(live.sentAs('room:spectate')).toEqual([expect.objectContaining({ code: 'OTHER2' })]);
  });

  it('is left as a watcher leaves, though a late lobby refusal came before its state', async () => {
    await boot();
    await act(async () => game.spectateRoom('WATCH2'));
    await live.deliver('room:error', { code: 'NOT_IN_ROOM', message: 'x' });
    await stateOf('W', null, 1);
    expect(game).toMatchObject(watching);
    await answer({ ok: true });
    await reconnect();
    expect(live.sentAs('room:spectate')).toEqual([expect.objectContaining({ code: 'WATCH2' })]);
    live.reset();
    await act(async () => game.leaveRoom());
    expect(sent()).toEqual(['room:unspectate']);
  });
});

describe('a seat taken back from another room', () => {
  it('is held from its first state, whichever order the rest comes in', async () => {
    await boot();
    await wait();
    await stateOf('B', 0, 1);
    expect(game).toMatchObject({ hasGame: true, gameState: { roomId: 'B' }, room: null });
    await live.deliver('room:state', room({ roomId: 'MINE', code: 'MINE23' }));
    await live.deliver('room:state', room({ roomId: 'B', code: 'BBBBBB', status: 'finished' }));
    await stateOf('B', 0, 1);
    expect(game).toMatchObject({ hasGame: true, gameState: { roomId: 'B' }, room: { roomId: 'B' } });
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('B');
  });
});
