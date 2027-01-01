// tests/native/spectateFailed.test.tsx — which teardown event leaving a table
// sends after a spectate attempt the server refused.
//
// `spectateRoom` claims the spectator flag before the server has answered, and
// the flag is what makes `leaveRoom` send `room:unspectate` instead of
// `room:leave`. Left set by a refusal it releases nothing on the next table the
// player actually sits at: the seat keeps being dealt hands and auto-passed
// while their own screen shows the lobby.
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, waitFor } from '@testing-library/react-native';

import { seat, state } from '../support/game';
import { renderAppHook } from './harness/renderApp';
import { room, wire } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';
import { ACTIVE_ROOM_KEY, WATCHED_ROOM_KEY } from '@/lib/storageKeys';
import { useOnlineGame } from './onlineSurface';

let live: FakeSocket;
async function mountProvider() {
  const view = await renderAppHook(() => useOnlineGame(), { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  live = view.socket();
  return view;
}
const sentEvents = () => live.sent.map((e) => e.event);

/** A sanitized seatless view — what a spectate the server accepted answers with. */
const spectatorState = () => wire(state({ players: [seat(0), seat(1)] }), null, { roomId: 'WATCHED' });

describe('a refused spectate', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('leaves the next table by releasing the seat, not by unspectating', async () => {
    const { result, unmount } = await mountProvider();

    await act(async () => result.current.spectateRoom('ZZZZZZ'));
    await live.deliver('room:error', { code: 'GAME_NOT_FOUND', message: 'Game not found' });
    await waitFor(() => expect(result.current.isSpectator).toBe(false));

    live.reset();
    await act(async () => result.current.leaveRoom());

    expect(sentEvents()).toContain('room:leave');
    expect(sentEvents()).not.toContain('room:unspectate');

    await unmount();
  });

  // The refusal can be slow, or never rendered at all; taking a seat settles
  // the question on its own.
  it('does not survive into a room the player joins', async () => {
    const { result, unmount } = await mountProvider();

    await act(async () => result.current.spectateRoom('ZZZZZZ'));
    await waitFor(() => expect(result.current.isSpectator).toBe(true));

    await act(async () => {
      void result.current.joinRoom('ABCDEF');
    });
    await waitFor(() => expect(result.current.isSpectator).toBe(false));

    live.reset();
    await act(async () => result.current.leaveRoom());

    expect(sentEvents()).toContain('room:leave');
    expect(sentEvents()).not.toContain('room:unspectate');

    await unmount();
  });

  const notBegun = async () => {
    await live.deliver('room:error', { code: 'MATCH_NOT_STARTED', message: 'not started' });
    await act(async () => live.acks.at(-1)!.answer({ ok: false, code: 'MATCH_NOT_STARTED' }));
  };

  it('of a match not begun waits without an error, asks again and goes in when it has', async () => {
    const { result, unmount } = await mountProvider();
    jest.useFakeTimers();
    await act(async () => result.current.spectateRoom('ABCDEF'));
    await notBegun();
    expect(result.current).toMatchObject({ watchWaits: true, isSpectator: false, error: null });

    await act(async () => jest.advanceTimersByTime(10_000));
    expect(live.sentAs('room:spectate')).toHaveLength(2);
    await notBegun();
    expect(result.current.watchWaits).toBe(true);

    await act(async () => jest.advanceTimersByTime(10_000));
    await live.deliver('game:state', spectatorState(), () => {});
    await act(async () => live.acks.at(-1)!.answer({ ok: true }));
    expect(result.current).toMatchObject({ watchWaits: false, isSpectator: true });
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(live.sentAs('room:spectate')).toHaveLength(3);
    jest.useRealTimers();
    await unmount();
  });

  it.each([
    ['another room', (game: ReturnType<typeof useOnlineGame>) => void game.joinRoom('GHJKLM')],
    ['stopping', (game: ReturnType<typeof useOnlineGame>) => game.stopWatchWait()],
  ])('of a match not begun is not asked for again after %s', async (_, leave) => {
    const { result, unmount } = await mountProvider();
    jest.useFakeTimers();
    await act(async () => result.current.spectateRoom('ABCDEF'));
    await notBegun();
    await act(async () => leave(result.current));
    await act(async () => jest.advanceTimersByTime(30_000));
    expect(result.current.watchWaits).toBe(false);
    expect(live.sentAs('room:spectate')).toHaveLength(1);
    jest.useRealTimers();
    await unmount();
  });

  const watching = async () => {
    const view = await mountProvider();
    await act(async () => view.result.current.spectateRoom('ABCDEF'));
    await live.deliver('game:state', spectatorState(), () => {});
    return view;
  };
  const reconnect = async () => {
    live.reset();
    await act(async () => {
      live.drop('transport close');
      live.open();
    });
  };
  const spectates = () => live.sentAs('room:spectate');

  it('is asked for again on a reconnect, as the server forgot the watcher with the socket', async () => {
    const { result, unmount } = await watching();
    await reconnect();
    expect(spectates()).toEqual([expect.objectContaining({ code: 'ABCDEF' })]);
    expect(result.current.isSpectator).toBe(true);
    await unmount();
  });

  it('refused on a reconnect, leaves no table standing and says why', async () => {
    const { result, unmount } = await watching();
    await reconnect();
    await live.deliver('room:error', { code: 'GAME_NOT_FOUND', message: 'Game not found' });
    expect(result.current.hasGame).toBe(false);
    expect(result.current.isSpectator).toBe(false);
    expect(result.current.error).toMatchObject({ surface: 'lobby', payload: { code: 'GAME_NOT_FOUND' } });
    await reconnect();
    expect(spectates()).toEqual([]);
    await unmount();
  });

  it('keeps the table through a refusal that is asked again, and lets it go when the last is refused too', async () => {
    const { result, unmount } = await watching();
    await reconnect();
    const unreachable = { code: 'TABLE_UNREACHABLE', message: 'unreachable' };
    const refuseAsk = async () => {
      await act(async () => live.acks.at(-1)!.answer({ ok: false, code: 'TABLE_UNREACHABLE' }));
      await live.deliver('room:error', unreachable);
    };
    for (const asked of [1, 2]) {
      expect(spectates()).toHaveLength(asked);
      await refuseAsk();
      expect(result.current).toMatchObject({ hasGame: true, isSpectator: true });
      // Any answer to a rejoin ends the wait before the next ask.
      await live.deliver('game:state', spectatorState(), () => {});
    }
    expect(spectates()).toHaveLength(3);
    await refuseAsk();
    expect(result.current).toMatchObject({ hasGame: false, isSpectator: false });
    await unmount();
  });

  it('says so when the table fails the ask in its answer alone, first asked or asked again', async () => {
    const failed = { surface: 'lobby', payload: { code: 'SERVER_ERROR' } };
    const answer = () => act(async () => live.acks.at(-1)!.answer({ ok: false, code: 'SERVER_ERROR' }));

    const first = await mountProvider();
    await act(async () => void first.result.current.spectateRoom('ABCDEF'));
    expect(first.result.current.isSpectator).toBe(true);
    await answer();
    expect(first.result.current.error).toMatchObject(failed);
    expect(first.result.current.isSpectator).toBe(false);
    await first.unmount();

    const again = await watching();
    await reconnect();
    await answer();
    expect(again.result.current).toMatchObject({ hasGame: false, isSpectator: false, error: failed });
    await again.unmount();
  });

  it('is not asked for again once the table is left, or a seat is taken', async () => {
    for (const end of ['leaveRoom', 'joinRoom'] as const) {
      const { result, unmount } = await watching();
      await act(async () => void (end === 'leaveRoom' ? result.current.leaveRoom() : result.current.joinRoom('FEDCBA')));
      if (end === 'joinRoom') await live.deliver('room:state', room({ code: 'FEDCBA' }));
      await reconnect();
      expect(spectates()).toEqual([]);
      await unmount();
    }
  });

  // The flag still has to do its job for someone who really is watching —
  // `room:leave` from a spectator runs the seated teardown for a table this
  // socket holds no seat at.
  describe('a table watched when the page was loaded again', () => {
    const keptCode = () => AsyncStorage.getItem(WATCHED_ROOM_KEY);
    const loadedAgain = async () => {
      const before = await watching();
      // Answered, or the ask is sent again on its own clock.
      await act(async () => live.acks.forEach((ack) => ack.answer({ ok: true })));
      await waitFor(async () => expect(await keptCode()).toBe('ABCDEF'));
      await before.unmount();
      live.reset();
      const again = await mountProvider();
      await waitFor(() => expect(spectates()).toContainEqual(expect.objectContaining({ code: 'ABCDEF' })));
      return again;
    };

    it('is watched again, until it is left', async () => {
      const { result, unmount } = await loadedAgain();
      await live.deliver('game:state', spectatorState(), () => {});
      expect(result.current).toMatchObject({ hasGame: true, isSpectator: true });
      await act(async () => result.current.leaveRoom());
      await waitFor(async () => expect(await keptCode()).toBeNull());
      await unmount();
    });

    it('is forgotten without a word when its match is gone', async () => {
      const { result, unmount } = await loadedAgain();
      await live.deliver('room:error', { code: 'GAME_NOT_FOUND', message: 'Game not found' });
      expect(result.current).toMatchObject({ isSpectator: false, error: null, rejoinFailed: true });
      expect(await keptCode()).toBeNull();
      await reconnect();
      expect(spectates()).toEqual([]);
      await unmount();
    });

    it('gives way to a seat the player holds', async () => {
      await AsyncStorage.setItem(WATCHED_ROOM_KEY, 'ABCDEF');
      await AsyncStorage.setItem(ACTIVE_ROOM_KEY, 'r1');
      const { unmount } = await mountProvider();
      await waitFor(() => expect(sentEvents()).toContain('game:rejoin'));
      expect(spectates()).toEqual([]);
      await unmount();
    });
  });

  it('leaves a table it is genuinely watching with room:unspectate', async () => {
    const { result, unmount } = await mountProvider();

    await act(async () => result.current.spectateRoom('ABCDEF'));
    await live.deliver('game:state', spectatorState(), () => {});
    await waitFor(() => expect(result.current.isSpectator).toBe(true));

    live.reset();
    await act(async () => result.current.leaveRoom());

    expect(sentEvents()).toContain('room:unspectate');
    expect(sentEvents()).not.toContain('room:leave');

    await unmount();
  });
});
