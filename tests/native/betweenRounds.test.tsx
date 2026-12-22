// tests/native/betweenRounds.test.tsx — a running match stays known between its rounds, though the
// rooms row reads `finished` there: the stored way back is kept, and a reconnect asks for the table.
import { afterEach, describe, it, expect } from '@jest/globals';
import { act } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderAppHook } from './harness/renderApp';
import { room, roundOver, wire } from './harness/wire';
import { aThreePlayed, state } from '../support/game';
import { useOnlineGame } from './onlineSurface';
import { ACTIVE_ROOM_KEY } from '@/lib/storageKeys';
import type { Card } from '@/lib/game/gameEngine';
import type { FakeSocket } from './mocks/socketIo';

const ROOM = room({
  roomId: 'R1',
  code: 'R1',
  status: 'in_progress',
  maxPlayers: 2,
  players: [
    { seatIndex: 0, userId: 'u1', username: 'Ana' },
    { seatIndex: 1, userId: 'u2', username: 'Besi' },
  ],
});
const round = (over: boolean) =>
  state({
    players: ['Ana', 'Besi'].map((name, i) => ({ id: `player_${i}`, name, hand: [] as Card[], type: 'human' as const })),
    roundOver: over,
    finishingOrder: over ? ['player_0', 'player_1'] : [],
    playedRanks: aThreePlayed(),
  });
const POINTS = { player_0: 3, player_1: 1 };

let live: FakeSocket;
const held = () => AsyncStorage.getItem(ACTIVE_ROOM_KEY);
const rejoins = () => live.sent.filter((e) => /rejoin/.test(e.event)).map((e) => [e.event, e.args[0]]);
const reconnect = async () => {
  live.reset();
  await act(async () => {
    live.drop('transport close');
    live.open();
  });
};
const deal = async (over: boolean) => live.deliver('game:state', wire(round(over), 0), () => {});

const mount = async () => {
  const view = await renderAppHook(() => useOnlineGame(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  live = view.socket();
  await live.deliver('room:state', ROOM);
  await deal(false);
  return view;
};

afterEach(() => AsyncStorage.clear());

describe('between the rounds of a running match', () => {
  it('keeps the way back, through the room reading finished', async () => {
    await mount();
    await deal(true);
    await live.deliver('game:round_over', roundOver(round(true), POINTS));
    await live.deliver('room:state', { ...ROOM, status: 'finished' });
    expect(await held()).toBe('R1');
  });

  it('asks for the table on every reconnect', async () => {
    await mount();
    await deal(true);
    await live.deliver('room:state', { ...ROOM, status: 'finished' });
    for (let drop = 0; drop < 2; drop++) {
      await reconnect();
      expect(rejoins()).toEqual([['game:rejoin', expect.objectContaining({ roomId: 'R1' })]]);
      await deal(true);
    }
  });

  it('forgets the table once the match is over, results re-sent included', async () => {
    await mount();
    await deal(true);
    await live.deliver('game:round_over', roundOver(round(true), POINTS, { matchOver: true }));
    expect(await held()).toBeNull();
    await deal(true);
    expect(await held()).toBeNull();
  });

  it('forgets a seat the table gave to a bot, and knows it again once it is taken back', async () => {
    const view = await mount();
    await deal(true);
    await live.deliver('game:seat_bot_takeover', {
      userId: 'u1',
      username: 'Ana',
      seatIndex: 0,
      code: 'PLAYER_LEFT_BOT_TAKEOVER',
      params: { username: 'Ana' },
      message: 'Ana left',
    });
    expect(await held()).toBeNull();
    await act(async () => view.result.current.reclaimSeat());
    await deal(true);
    expect(await held()).toBe('R1');
  });
});

describe('at the results of a finished match', () => {
  const finished = async () => {
    const view = await mount();
    await deal(true);
    await live.deliver('game:round_over', roundOver(round(true), POINTS, { matchOver: true }));
    return view;
  };
  /** What the server answers a rejoin at the results with. */
  const answered = async () => {
    await live.deliver('room:state', { ...ROOM, status: 'finished' });
    await deal(true);
    await live.deliver('game:round_over', roundOver(round(true), POINTS, { matchOver: true }));
  };

  it('takes the seat back on every reconnect, so a vote for another match still counts', async () => {
    await finished();
    for (let drop = 0; drop < 3; drop++) {
      await reconnect();
      expect(rejoins()).toEqual([['game:rejoin', expect.objectContaining({ roomId: 'R1' })]]);
      await answered();
    }
    expect(await held()).toBeNull();
  });

  it.each(['GAME_NOT_FOUND', 'UNAUTHORIZED'])('stays on them when the table is gone: %s', async (code) => {
    const view = await finished();
    await reconnect();
    await live.deliver('game:rejoin_failed', { code, message: code, roomId: 'R1' });
    expect(view.result.current.gameState?.roundOver).toBe(true);
    expect(view.result.current.matchState.over).toBe(true);
    expect(view.result.current.rejoinFailed).toBe(false);
  });

  it('asks nothing for a seat the table gave to a bot', async () => {
    await finished();
    await answered();
    await live.deliver('game:seat_bot_takeover', { userId: 'u1', username: 'Ana', seatIndex: 0, code: 'PLAYER_LEFT_BOT_TAKEOVER', message: 'Ana left' });
    await reconnect();
    expect(rejoins()).toEqual([]);
  });

  it('asks nothing for the game of a room since left for another', async () => {
    await mount();
    await live.deliver('game:state', wire(round(true), 0, { roomId: 'R1', epoch: 1, seq: 9 }), () => {});
    await live.deliver('game:round_over', roundOver(round(true), POINTS, { matchOver: true }));
    await live.deliver('room:state', { ...ROOM, roomId: 'R2', code: 'R2', status: 'waiting' });
    await reconnect();
    expect(rejoins()).toEqual([['room:rejoin', expect.objectContaining({ code: 'R2' })]]);
  });

  it('sends a watcher back to watching, not to a seat', async () => {
    const view = await renderAppHook(() => useOnlineGame(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
    live = view.socket();
    await act(async () => view.result.current.spectateRoom('ABCDEF'));
    await live.deliver('game:state', wire(round(true), null), () => {});
    await live.deliver('game:round_over', roundOver(round(true), POINTS, { matchOver: true }));
    await live.deliver('room:state', { ...ROOM, status: 'finished' });
    await reconnect();
    expect(rejoins()).toEqual([]);
    expect(live.sentAs('room:spectate')).toHaveLength(1);
  });
});
