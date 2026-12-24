// tests/native/onlineRoutingInFlight.test.tsx — what the table does while a
// navigation is still landing is judged once it lands.
//
// `useSegments` names the place a navigation left until the router arrives, so
// the router holds off judging that stale place. A table lost in that window
// must still be followed: skipped outright, it leaves the player on a game
// screen's spinner with nothing left to wait for.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { act } from '@testing-library/react-native';
import { standRoom } from '@/components/rooms/flightPlan';
import { useOnlineConnection, useOnlineRoom } from '@/context/onlineGameHooks';
import { useOnlineRouting } from '@/context/useOnlineRouting';
import { state } from '../support/game';
import { renderAppHook } from './harness/renderApp';
import { room, wire } from './harness/wire';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
const mockSegments = { now: ['(online)'] };

jest.mock('expo-router', () => ({
  router: { replace: (to: unknown) => mockReplace(to), push: (to: unknown) => mockPush(to), dismissTo: (to: unknown) => mockDismissTo(to), back: jest.fn() },
  useSegments: () => mockSegments.now,
}));

const useRouted = () => {
  useOnlineRouting();
  return { room: useOnlineRoom(), connection: useOnlineConnection() };
};

let accounts = 0;

describe('a table whose room clears before it opens', () => {
  let opened: (() => void) | null = null;
  let stand: () => void;
  beforeEach(() => {
    for (const spy of [mockReplace, mockPush]) spy.mockClear();
    mockDismissTo.mockReset();
    stand = standRoom({ mode: 'friends', seats: () => [], leave: (then) => void (opened = then) });
  });
  afterEach(() => stand());

  const starting = async () => {
    const userId = `u${++accounts}`;
    mockSegments.now = ['(online)'];
    const view = await renderAppHook(useRouted, { user: { id: userId, username: 'Ana' }, online: true, connected: true });
    await view.socket().deliver('room:state', room({ roomId: 'r1', hostUserId: userId }));
    mockSegments.now = ['(online)', 'room'];
    await view.rerender();
    await view.socket().deliver('game:state', wire(state(), 0), () => {});
    expect(mockReplace).not.toHaveBeenCalled();
    return view;
  };

  it('opens it once the room has cleared', async () => {
    const view = await starting();
    await act(async () => opened!());
    expect(mockReplace.mock.calls).toEqual([['/(online)/game']]);
    await view.unmount();
  });

  it('goes back to the lobby when the table is gone by then', async () => {
    const view = await starting();
    await act(async () => view.result.current.room.leaveRoom());
    await act(async () => opened!());
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockDismissTo.mock.calls).toEqual([['/(online)']]);
    await view.unmount();
  });

  it('tells of a refused rejoin by then, and consumes it', async () => {
    const view = await starting();
    await view.socket().deliver('connect');
    await view.socket().deliver('game:rejoin_failed', { roomId: 'r1', code: 'GAME_NOT_FOUND', message: 'That room has closed.' });
    await act(async () => opened!());
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockDismissTo.mock.calls).toEqual([['/(online)']]);
    expect(view.result.current.connection.rejoinFailed).toBe(false);
    await view.unmount();
  });

  it('opens nothing for a player who has left', async () => {
    const view = await starting();
    mockSegments.now = ['(online)', 'friends'];
    await view.rerender();
    await act(async () => opened!());
    expect(mockReplace).not.toHaveBeenCalled();
    await view.unmount();
    const gone = await starting();
    await gone.unmount();
    await act(async () => opened!());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('a table lost while the room is being replaced by the game', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockDismissTo.mockReset();
    mockPush.mockClear();
    mockSegments.now = ['(online)'];
  });

  /** Seated in a room whose game starts, then `lose` takes the table before the game screen lands. */
  const startThenLose = async (lose: (view: Awaited<ReturnType<typeof mount>>) => Promise<void>) => {
    const view = await mount();
    await view.socket().deliver('room:state', room({ roomId: 'r1', hostUserId: view.userId }));
    expect(mockPush).toHaveBeenLastCalledWith('/(online)/room');
    mockSegments.now = ['(online)', 'room'];
    await view.rerender();
    await view.socket().deliver('game:state', wire(state(), 0), () => {});
    expect(mockReplace).toHaveBeenLastCalledWith('/(online)/game');

    await lose(view);
    mockSegments.now = ['(online)', 'game'];
    await view.rerender();
    return view;
  };
  const mount = async () => {
    const userId = `u${++accounts}`;
    const view = await renderAppHook(useRouted, { user: { id: userId, username: 'Ana' }, online: true, connected: true });
    return { ...view, userId };
  };

  it('leaves the game for the lobby once it lands', async () => {
    const view = await startThenLose(async ({ result }) => act(async () => result.current.room.leaveRoom()));

    expect(mockDismissTo.mock.calls).toEqual([['/(online)']]);
    expect(mockReplace).toHaveBeenCalledTimes(1);

    await view.unmount();
  });

  it('acts on a refused rejoin before consuming it', async () => {
    const failedWhenLeft: boolean[] = [];
    const view = await startThenLose(async (v) => {
      mockDismissTo.mockImplementation(() => failedWhenLeft.push(v.result.current.connection.rejoinFailed));
      await v.socket().deliver('connect');
      await v.socket().deliver('game:rejoin_failed', { roomId: 'r1', code: 'GAME_NOT_FOUND', message: 'That room has closed.' });
    });

    expect(mockDismissTo).toHaveBeenLastCalledWith('/(online)');
    expect(failedWhenLeft.at(-1)).toBe(true);
    expect(view.result.current.connection.rejoinFailed).toBe(false);

    await view.unmount();
  });
});
