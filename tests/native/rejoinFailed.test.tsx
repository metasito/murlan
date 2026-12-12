// tests/native/rejoinFailed.test.tsx — who a `game:rejoin_failed` is allowed
// to tear down.
//
// The reply is asynchronous, so a failure for the room the player *was* in can
// land after they have already moved to another one. Only a reply naming the
// room still awaited may tear anything down.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, waitFor } from '@testing-library/react-native';

import { useOnlineGame } from './onlineSurface';
import { useBanner } from '@/context/NotificationContext';
import { renderAppHook } from './harness/renderApp';
import { room, wire } from './harness/wire';
import type { FakeSocket } from './mocks/socketIo';
import { en as locale } from '@/locales/en';
import { translateServerPayload } from '@/lib/i18n';
import { INTENT_ACK_TIMEOUT_MS } from '@/lib/sendIntent';
import { state } from '../support/game';

import { ACTIVE_ROOM_KEY, WAITING_ROOM_KEY } from '@/lib/storageKeys';
import { DISCONNECT_GRACE_MS } from '@/shared/rejoin';
import { rejoinRun, unansweredRun } from '../support/rejoinRun';

/**
 * Both contexts in one callback: the notice the teardown raises is the other
 * half of what this file is about, and `renderHook` renders exactly one hook.
 */
const useRejoin = () => ({
  game: useOnlineGame(),
  notification: useBanner().notification,
});

const roomState = (roomId: string) =>
  room({ roomId, code: roomId, status: 'in_progress', maxPlayers: 2, players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }] });

let live: FakeSocket;
const emitted = () => live.sent.map((e) => ({ event: e.event, payload: e.args[0] }));

/** Mounts the provider with `value` persisted under `key`, so it asks `event` on mount. */
async function mountAsking(key: string, value: string, event: 'game:rejoin' | 'room:rejoin', payload: object) {
  await AsyncStorage.setItem(key, value);
  const hook = await renderAppHook(useRejoin, { user: { id: 'u1', username: 'Ana' }, online: true, connected: true });
  live = hook.socket();
  // The persisted handle is read back asynchronously; the rejoin follows it.
  await waitFor(() => expect(emitted()).toContainEqual({ event, payload: expect.objectContaining(payload) }));
  return hook;
}

const mountRejoining = (roomId: string) => mountAsking(ACTIVE_ROOM_KEY, roomId, 'game:rejoin', { roomId });

const failure = (roomId: string) => ({
  roomId,
  code: 'GAME_NOT_FOUND',
  message: 'Game not found',
});

type Refusal = { roomId: string; code: string; message: string };
const refusal = (code: string): Refusal => ({ roomId: 'R1', code, message: 'The server said no.' });

const rejoins = () => emitted().filter((e) => e.event === 'game:rejoin');
const RUN = rejoinRun();
const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

/** Mounts rejoining R1, with every ack answered `code`, as the server's `decline` does before it tells. */
async function mountRefused(code: string) {
  const hook = await mountRejoining('R1');
  live.acks.forEach((ack) => ack.answer({ ok: false, code }));
  live.reset();
  live.answering = { ok: false, code };
  return hook;
}

/** Refuses every step of the schedule, checking each is asked again on time, then refuses once more. */
async function exhaust(hook: Awaited<ReturnType<typeof mountRejoining>>, payload: Refusal) {
  const before = rejoins().length;
  for (const [step, ms] of RUN.entries()) {
    await live.deliver('game:rejoin_failed', payload);
    expect(hook.result.current.game.rejoinFailed).toBe(false);
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('R1');
    await advance(ms - 1);
    expect(rejoins()).toHaveLength(before + step);
    await advance(1);
    expect(rejoins()).toHaveLength(before + step + 1);
    expect(rejoins().at(-1)?.payload).toEqual(expect.objectContaining({ roomId: 'R1' }));
  }
  await live.deliver('game:rejoin_failed', payload);
}

/** One more refusal is asked again at the schedule's first step: the budget is fresh. */
async function expectFreshBudget(payload: Refusal) {
  const before = rejoins().length;
  await live.deliver('game:rejoin_failed', payload);
  await advance(RUN[0] - 1);
  expect(rejoins()).toHaveLength(before);
  await advance(1);
  expect(rejoins()).toHaveLength(before + 1);
}

describe('game:rejoin_failed', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("Riprova cuts the socket, opens it again, and rejoins through the connect handler", async () => {
    const { result, unmount } = await mountRejoining('R1');
    live.reset();

    await act(async () => result.current.game.retryConnection());

    expect(live.disconnect).toHaveBeenCalledTimes(1);
    expect(live.connect).toHaveBeenCalledTimes(1);
    expect(live.disconnect.mock.invocationCallOrder[0]).toBeLessThan(live.connect.mock.invocationCallOrder[0]);
    expect(emitted()).toEqual([]);
    await act(async () => live.open());
    await waitFor(() =>
      expect(emitted()).toContainEqual({ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) })
    );
    await unmount();
  });

  it('ignores a reply for a room the player has already left behind', async () => {
    const { result, unmount } = await mountRejoining('R1');

    await live.deliver('room:state', roomState('R2'));
    await waitFor(() => expect(result.current.game.room?.roomId).toBe('R2'));

    await live.deliver('game:rejoin_failed', failure('R1'));

    expect(result.current.game.room?.roomId).toBe('R2');
    expect(result.current.game.rejoinFailed).toBe(false);
    expect(result.current.notification).toBeNull();

    await unmount();
  });

  it('ignores a reply that names no room, whatever its code', async () => {
    const { result, unmount } = await mountRejoining('R1');

    await live.deliver('game:rejoin_failed', { code: 'GAME_NOT_FOUND', message: 'Game not found' });

    expect(result.current.game.rejoinFailed).toBe(false);
    expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('R1');
    expect(result.current.notification).toBeNull();
    await unmount();
  });

  it('still tears down while that room is the outstanding attempt', async () => {
    const { result, unmount } = await mountRejoining('R1');

    await live.deliver('game:rejoin_failed', failure('R1'));

    await waitFor(() => expect(result.current.game.rejoinFailed).toBe(true));
    expect(result.current.game.room).toBeNull();
    // The whole point of the code: the player is told which failure this was,
    // in their own language, rather than watching the table disappear.
    expect(result.current.notification?.message).toBe(locale['server.GAME_NOT_FOUND']);
    // The seat is the disconnect grace timer's to release, not this path's.
    expect(emitted().map((e) => e.event)).not.toContain('room:leave');

    await unmount();
  });

  describe('refused', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it.each<[string, (payload: Refusal) => string]>([
      ['TABLE_UNREACHABLE', () => locale['server.TABLE_UNREACHABLE']],
      ['RATE_LIMITED', translateServerPayload],
      ['SERVER_ERROR', translateServerPayload],
      ['SOMETHING_NEW', (payload) => payload.message],
    ])('%s is asked again on the schedule and never clears the way back in', async (code, notice) => {
      const payload = refusal(code);
      const hook = await mountRefused(code);

      await exhaust(hook, payload);
      await advance(60_000);

      expect(rejoins()).toHaveLength(RUN.length);
      expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('R1');
      expect(hook.result.current.game.rejoinFailed).toBe(false);
      expect(hook.result.current.notification).toEqual(
        expect.objectContaining({ title: locale['onlineGame.rejoinStalledTitle'], message: notice(payload), sticky: true })
      );
      await hook.unmount();
    });

    it('a refusal that names the server grace bounds the run by it, not by the default', async () => {
      const GRACE = 20_000;
      const told = { ...refusal('TABLE_UNREACHABLE'), graceMs: GRACE };
      const short = rejoinRun(0, GRACE);
      expect(short.length).toBeLessThan(RUN.length);
      const hook = await mountRefused('TABLE_UNREACHABLE');

      for (const ms of short) {
        await live.deliver('game:rejoin_failed', told);
        await advance(ms);
      }
      await live.deliver('game:rejoin_failed', told);

      expect(hook.result.current.notification?.sticky).toBe(true);
      const asked = rejoins().length;
      expect(asked).toBe(short.length);
      await advance(DISCONNECT_GRACE_MS);
      expect(rejoins()).toHaveLength(asked);
      await hook.unmount();
    });

    it('a grace far above any the server holds is not trusted: the run keeps the default bound', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');

      for (const ms of RUN) {
        await live.deliver('game:rejoin_failed', { ...refusal('TABLE_UNREACHABLE'), graceMs: 10 * DISCONNECT_GRACE_MS + 1 });
        await advance(ms);
      }
      await live.deliver('game:rejoin_failed', { ...refusal('TABLE_UNREACHABLE'), graceMs: 10 * DISCONNECT_GRACE_MS + 1 });

      expect(hook.result.current.notification?.sticky).toBe(true);
      expect(rejoins()).toHaveLength(RUN.length);
      await hook.unmount();
    });

    it('a replaced session takes the notice down', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');
      await exhaust(hook, refusal('TABLE_UNREACHABLE'));
      expect(hook.result.current.notification?.sticky).toBe(true);

      await live.deliver('socket:error', { code: 'SESSION_REPLACED', message: 'Signed in elsewhere' });

      expect(hook.result.current.notification).toBeNull();
      await hook.unmount();
    });

    it('live state after the schedule is spent takes the notice down', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');
      await exhaust(hook, refusal('TABLE_UNREACHABLE'));
      expect(hook.result.current.notification?.sticky).toBe(true);

      await live.deliver('game:state', wire(state(), 0), () => {});

      expect(hook.result.current.notification).toBeNull();
      await hook.unmount();
    });

    it('a table on screen stays on screen when the schedule is spent', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');
      await live.deliver('room:state', roomState('R1'));
      await live.deliver('connect');

      await exhaust(hook, refusal('TABLE_UNREACHABLE'));

      expect(hook.result.current.game.room?.roomId).toBe('R1');
      expect(hook.result.current.game.rejoinFailed).toBe(false);
      expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBe('R1');
      await hook.unmount();
    });

    it('pressing the exhaustion notice asks afresh', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');
      await exhaust(hook, refusal('TABLE_UNREACHABLE'));
      const spent = rejoins().length;

      await act(async () => hook.result.current.notification?.onPress?.());

      expect(rejoins()).toHaveLength(spent + 1);
      expect(rejoins().at(-1)?.payload).toEqual(expect.objectContaining({ roomId: 'R1' }));
      await expectFreshBudget(refusal('TABLE_UNREACHABLE'));
      await hook.unmount();
    });

    it.each(['SEAT_RELEASED', 'GAME_NOT_FOUND', 'GAME_NO_LONGER_VALID', 'UNAUTHORIZED', 'INVALID_PAYLOAD'])(
      '%s ends the rejoin and clears the handles',
      async (code) => {
        const hook = await mountRefused(code);

        await live.deliver('game:rejoin_failed', refusal(code));
        await advance(60_000);

        expect(hook.result.current.game.rejoinFailed).toBe(true);
        expect(await AsyncStorage.getItem(ACTIVE_ROOM_KEY)).toBeNull();
        expect(rejoins()).toEqual([]);
        await hook.unmount();
      }
    );

    it('a connect after the schedule is spent asks afresh with the kept room', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');
      await exhaust(hook, refusal('TABLE_UNREACHABLE'));
      const spent = rejoins().length;

      await act(async () => hook.result.current.game.retryConnection());
      await act(async () => live.open());

      expect(rejoins()).toHaveLength(spent + 1);
      expect(rejoins().at(-1)?.payload).toEqual(expect.objectContaining({ roomId: 'R1' }));
      await expectFreshBudget(refusal('TABLE_UNREACHABLE'));
      await hook.unmount();
    });

    it('two connects in quick succession, each refused, leave one retry pending', async () => {
      const hook = await mountRefused('TABLE_UNREACHABLE');

      await live.deliver('game:rejoin_failed', refusal('TABLE_UNREACHABLE'));
      for (let i = 0; i < 2; i++) {
        await live.deliver('connect');
        await live.deliver('game:rejoin_failed', refusal('TABLE_UNREACHABLE'));
      }
      await advance(RUN[0]);

      expect(rejoins()).toHaveLength(3);
      await hook.unmount();
    });
  });

  describe('unanswered', () => {
    const UNANSWERED = unansweredRun();
    const askedAgainAfter = INTENT_ACK_TIMEOUT_MS + UNANSWERED[0];

    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('an unanswered game:rejoin is asked again once its ack times out', async () => {
      expect(askedAgainAfter).toBeGreaterThanOrEqual(5_000);
      expect(askedAgainAfter).toBeLessThanOrEqual(8_000);
      const hook = await mountRejoining('R1');
      live.reset();

      await advance(askedAgainAfter - 1);
      expect(rejoins()).toEqual([]);
      await advance(1);
      expect(rejoins()).toEqual([{ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) }]);
      await hook.unmount();
    });

    it('a run lasts no longer than the grace: unanswered, it is spent with its notice by then and asks no more', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await advance(DISCONNECT_GRACE_MS);
      expect(hook.result.current.notification?.sticky).toBe(true);
      const asked = rejoins().length;
      await advance(DISCONNECT_GRACE_MS);
      expect(rejoins()).toHaveLength(asked);
      await hook.unmount();
    });

    it('a schedule spent unanswered leaves a notice that stays and asks afresh', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await advance(DISCONNECT_GRACE_MS);
      expect(rejoins()).toHaveLength(UNANSWERED.length);
      expect(hook.result.current.notification).toEqual(
        expect.objectContaining({
          title: locale['onlineGame.rejoinStalledTitle'],
          message: locale['onlineGame.rejoinUnanswered'],
          sticky: true,
        })
      );

      await act(async () => hook.result.current.notification?.onPress?.());
      expect(rejoins()).toHaveLength(UNANSWERED.length + 1);
      await hook.unmount();
    });

    it('a room:error after an unanswered room:rejoin ran out is not read as its refusal', async () => {
      const hook = await mountAsking(WAITING_ROOM_KEY, 'ABCD', 'room:rejoin', { code: 'ABCD' });
      live.reset();
      await advance(DISCONNECT_GRACE_MS);

      await live.deliver('room:error', { code: 'ROOM_NOT_FOUND', message: 'gone' });

      expect(await AsyncStorage.getItem(WAITING_ROOM_KEY)).toBe('ABCD');
      await hook.unmount();
    });

    it.each(['RATE_LIMITED', 'SERVER_ERROR'])('a room:rejoin refused as %s is asked again', async (code) => {
      const hook = await mountAsking(WAITING_ROOM_KEY, 'ABCD', 'room:rejoin', { code: 'ABCD' });
      live.acks.forEach((ack) => ack.answer({ ok: false, code }));
      live.reset();

      await advance(RUN[0]);
      expect(live.sentAs('room:rejoin')).toEqual([expect.objectContaining({ code: 'ABCD' })]);
      await hook.unmount();
    });

    it('a room:rejoin refused on every ask of its run shows the refusal once', async () => {
      const hook = await mountAsking(WAITING_ROOM_KEY, 'ABCD', 'room:rejoin', { code: 'ABCD' });
      const shown: unknown[] = [];
      const refuseEveryAsk = async () => {
        await live.deliver('room:error', { code: 'TABLE_UNREACHABLE', message: 'unreachable' });
        live.acks.forEach((ack) => ack.answer({ ok: false, code: 'TABLE_UNREACHABLE' }));
        live.acks.length = 0;
        shown.push(hook.result.current.game.error?.seq);
      };
      await refuseEveryAsk();
      for (const ms of RUN) {
        await advance(ms);
        await refuseEveryAsk();
      }

      expect(live.sentAs('room:rejoin').length).toBeGreaterThan(1);
      expect(new Set(shown).size).toBe(1);
      expect(shown[0]).toBeDefined();
      await hook.unmount();
    });

    it("a room intent's refusal sharing the told code is shown, and so is another code", async () => {
      const hook = await mountAsking(WAITING_ROOM_KEY, 'ABCD', 'room:rejoin', { code: 'ABCD' });
      const refused = async (code: string) => {
        await live.deliver('room:error', { code, message: code });
        return hook.result.current.game.error?.seq;
      };
      const told = await refused('RATE_LIMITED');
      expect(await refused('RATE_LIMITED')).toBe(told);

      await act(async () => hook.result.current.game.setRoomVisibility('public'));
      const visibility = await refused('RATE_LIMITED');
      expect(visibility).not.toBe(told);
      expect(await refused('TABLE_UNREACHABLE')).not.toBe(visibility);
      await hook.unmount();
    });

    it('an unanswered room:rejoin is asked again', async () => {
      const hook = await mountAsking(WAITING_ROOM_KEY, 'ABCD', 'room:rejoin', { code: 'ABCD' });
      live.reset();

      await advance(askedAgainAfter - 1);
      expect(live.sentAs('room:rejoin')).toEqual([]);
      await advance(1);
      expect(live.sentAs('room:rejoin')).toEqual([expect.objectContaining({ code: 'ABCD' })]);
      await hook.unmount();
    });

    it('a rejoin answered with live state is not asked again', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await live.deliver('game:state', wire(state(), 0), () => {});
      await advance(60_000);

      expect(rejoins()).toEqual([]);
      await hook.unmount();
    });

    it('a refusal whose ack is lost schedules one re-ask, not two', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await live.deliver('game:rejoin_failed', refusal('TABLE_UNREACHABLE'));
      await advance(INTENT_ACK_TIMEOUT_MS + RUN[0] + RUN[1] - 1);

      expect(rejoins()).toHaveLength(1);
      await hook.unmount();
    });

    it('a late ack timeout for an earlier ask does not add an ask', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await live.deliver('game:rejoin_failed', refusal('TABLE_UNREACHABLE'));
      await advance(RUN[0]);
      expect(rejoins()).toHaveLength(1);
      await advance(INTENT_ACK_TIMEOUT_MS - RUN[0]);
      expect(rejoins()).toHaveLength(1);
      // Past where a re-ask armed by the first ask's timeout would land, short of the second ask's own.
      await advance(RUN[0] + RUN[1] - 1);
      expect(rejoins()).toHaveLength(1);
      await hook.unmount();
    });

    it('silence that lands after unmount asks nothing', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await hook.unmount();
      await advance(60_000);

      expect(rejoins()).toEqual([]);
    });

    it('silence while the socket is down is left to the connect handler', async () => {
      const hook = await mountRejoining('R1');
      live.reset();

      await act(async () => live.drop('transport close'));
      await advance(60_000);
      expect(rejoins()).toEqual([]);

      await act(async () => live.open());
      expect(rejoins()).toEqual([{ event: 'game:rejoin', payload: expect.objectContaining({ roomId: 'R1' }) }]);
      await hook.unmount();
    });
  });

  // The provider outlives the game screen, so the flag has to be cleared by
  // every entry into a table as well as on the way out of one — a spectator
  // arriving with it still set is bounced out of the game screen on sight.
  it('does not survive into a spectated table', async () => {
    const { result, unmount } = await mountRejoining('R1');

    await live.deliver('game:rejoin_failed', failure('R1'));
    await waitFor(() => expect(result.current.game.rejoinFailed).toBe(true));

    await waitFor(() => result.current.game.spectateRoom('ABCDEF'));
    await waitFor(() => expect(result.current.game.rejoinFailed).toBe(false));
    expect(emitted()).toContainEqual({
      event: 'room:spectate',
      payload: expect.objectContaining({ code: 'ABCDEF' }),
    });

    await unmount();
  });
});
