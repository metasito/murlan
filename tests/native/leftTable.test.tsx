// The vote deadline hands a still-connected player's seat to a bot (#1731): their own
// takeover is a state with a way back, everyone else's is only a notice.
import { describe, it, expect, jest } from '@jest/globals';
import { act } from '@testing-library/react-native';
import { renderAppHook } from './harness/renderApp';
import { nextSeq, room } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';

import type { WireGameState } from '@/shared/protocol';
import { useOnlineGame } from './onlineSurface';
import { useBanner } from '@/context/NotificationContext';
import { rejoinRun } from '../support/rejoinRun';
import { aThreePlayed } from '../support/game';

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

const table = (roundOver: boolean): WireGameState => ({
  players: [
    { id: 'player_0', name: 'Ana', hand: [], type: 'human', handCount: 0, vacated: false },
    { id: 'player_1', name: 'Besi', hand: [], type: 'human', handCount: 0, vacated: false },
  ],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: 'free_for_all',
  roundOver,
  finishingOrder: roundOver ? ['player_0', 'player_1'] : [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: 'deal' },
  roomId: 'R1', epoch: 1, seq: nextSeq(),
  turn: '0',
  viewerSeatIndex: 0,
  turnRemainingMs: 30_000,
});

const takeover = (userId: string, username: string, seatIndex: number) => ({
  userId,
  username,
  seatIndex,
  code: 'PLAYER_LEFT_BOT_TAKEOVER',
  params: { username },
  message: `${username} left`,
});

let live: FakeSocket;

const mount = () => mountWith(() => useOnlineGame());

const mountWith = async <T,>(hook: () => T) => {
  const view = await renderAppHook(hook, {
    user: { id: 'u1', username: 'Ana' },
    online: true,
    connected: true,
  });
  live = view.socket();
  await live.deliver('room:state', ROOM);
  await live.deliver('game:state', table(true), () => {});
  live.reset();
  return view;
};

/** Refuses the reclaim on every ask until its run is spent. */
const spendTheRun = async () => {
  for (const ms of [...rejoinRun(), 0]) {
    await live.deliver('game:rejoin_failed', { roomId: 'R1', code: 'TABLE_UNREACHABLE', message: 'unreachable' });
    await act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  }
};

const rejoins = () => live.sent.filter((e) => e.event === 'game:rejoin').map((e) => ({ event: e.event, payload: e.args[0] }));

describe('leftTable', () => {
  it("is set by a takeover naming the viewer's own userId", async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    expect(view.result.current.leftTable).toBe('vacated');
    await view.unmount();
  });

  it('is not set by a takeover naming someone else', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u2', 'Besi', 1));
    expect(view.result.current.leftTable).toBeNull();
    await view.unmount();
  });

  it('never reclaims on its own: game:rejoin goes out only on reclaimSeat', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    expect(rejoins()).toEqual([]);

    await act(async () => view.result.current.reclaimSeat());
    expect(rejoins()).toEqual([{ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) }]);
    expect(view.result.current.leftTable).toBe('reclaiming');
    await view.unmount();
  });

  it('a second press while the reclaim is in flight sends nothing', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    await act(async () => view.result.current.reclaimSeat());
    await act(async () => view.result.current.reclaimSeat());
    expect(rejoins()).toHaveLength(1);
    await view.unmount();
  });

  it('a SERVER_ERROR reply retries through the same rejoin, still in flight', async () => {
    jest.useFakeTimers();
    try {
      const view = await mount();
      await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
      await act(async () => view.result.current.reclaimSeat());

      await live.deliver('game:rejoin_failed', { roomId: 'R1', code: 'SERVER_ERROR', message: 'blip' });
      expect(view.result.current.leftTable).toBe('reclaiming');
      await act(async () => {
        jest.advanceTimersByTime(rejoinRun()[0]!);
      });
      expect(rejoins()).toHaveLength(2);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a reclaim whose schedule is spent can be pressed again', async () => {
    jest.useFakeTimers();
    try {
      const view = await mount();
      await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
      await act(async () => view.result.current.reclaimSeat());

      await spendTheRun();
      expect(view.result.current.leftTable).toBe('vacated');

      const spent = rejoins().length;
      await act(async () => view.result.current.reclaimSeat());
      expect(view.result.current.leftTable).toBe('reclaiming');
      expect(rejoins()).toHaveLength(spent + 1);
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('pressing the notice of a spent reclaim reclaims again', async () => {
    jest.useFakeTimers();
    try {
      const view = await mountWith(() => ({ game: useOnlineGame(), notification: useBanner().notification }));
      await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
      await act(async () => view.result.current.game.reclaimSeat());
      await spendTheRun();
      expect(view.result.current.notification?.sticky).toBe(true);

      const spent = rejoins().length;
      await act(async () => view.result.current.notification?.onPress?.());
      expect(rejoins()).toHaveLength(spent + 1);
      expect(view.result.current.game.leftTable).toBe('reclaiming');
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is cleared by the game:state that seats the viewer again', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    await act(async () => view.result.current.reclaimSeat());

    await live.deliver('game:state', table(false), () => {});
    expect(view.result.current.leftTable).toBeNull();
    await view.unmount();
  });

  // The server sends a vacated player no game:state, only what goes to the whole room.
  it('holds through the room broadcasts that still reach a vacated player', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));

    await live.deliver('game:vote_state', { votes: ['u2'], total: 1 });
    await live.deliver('room:state', ROOM);
    await live.deliver('game:seat_bot_takeover', takeover('u2', 'Besi', 1));

    expect(view.result.current.leftTable).toBe('vacated');
    expect(view.result.current.mySeatIndex).toBe(0);
    await act(async () => view.result.current.reclaimSeat());
    expect(rejoins()).toEqual([{ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) }]);
    await view.unmount();
  });

  // The rooms row reads `finished` between the rounds of a live match, and a room broadcast
  // (an invite declined, a friend removed) carries it to a player sitting on the results screen.
  it("still reclaims after a room:state reading 'finished' between rounds", async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    await live.deliver('room:state', { ...ROOM, status: 'finished' });

    await act(async () => view.result.current.reclaimSeat());
    expect(rejoins()).toEqual([{ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) }]);
    expect(view.result.current.leftTable).toBe('reclaiming');
    await view.unmount();
  });

  it('a reconnect does not reclaim the seat for the player', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));

    await act(async () => {
      live.drop('transport close');
      live.open();
    });
    expect(rejoins()).toEqual([]);
    expect(view.result.current.leftTable).toBe('vacated');
    await view.unmount();
  });

  it('is cleared by leaving the table', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));

    await act(async () => view.result.current.leaveRoom());
    expect(view.result.current.leftTable).toBeNull();
    await view.unmount();
  });

  // The server maps no table to the socket that reconnects, so an unnamed leave frees nothing there.
  it('leaving while the connection is down names the table', async () => {
    const view = await mount();
    await act(async () => live.drop('transport close'));
    await act(async () => view.result.current.leaveRoom());
    await act(async () => live.open());
    expect(view.socket().sentAs('room:leave')).toEqual([expect.objectContaining({ roomId: 'R1' })]);
    await view.unmount();
  });

  it('a released seat after the reclaim goes through the rejoin teardown', async () => {
    const view = await mount();
    await live.deliver('game:seat_bot_takeover', takeover('u1', 'Ana', 0));
    await act(async () => view.result.current.reclaimSeat());

    await live.deliver('game:rejoin_failed', { roomId: 'R1', code: 'SEAT_RELEASED', message: 'released' });
    expect(view.result.current.rejoinFailed).toBe(true);
    expect(view.result.current.room).toBeNull();
    expect(view.result.current.leftTable).toBeNull();
    await view.unmount();
  });
});
