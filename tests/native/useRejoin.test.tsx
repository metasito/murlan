// tests/native/useRejoin.test.tsx — a refusal that is no verdict is asked again
// on the shared schedule, and the schedule's end keeps the way back in.
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { useRejoin } from '@/context/useRejoin';
import { rejoinRun } from '../support/rejoinRun';
import type { Socket } from '@/lib/socket';
import type { WireGameState, WireRoomState } from '@/shared/protocol';

const emitted: { event: string; payload?: unknown }[] = [];

const mockSocket = {
  connected: false,
  on() {},
  off() {},
  timeout() {
    return mockSocket;
  },
  emit(event: string, payload?: unknown) {
    emitted.push({ event, payload });
  },
} as unknown as Socket;

const playing: WireRoomState = {
  roomId: 'R1',
  code: 'ABCD',
  hostUserId: 'u1',
  status: 'in_progress',
  gameMode: 'free_for_all',
  visibility: 'private',
  maxPlayers: 2,
  autoStart: false,
  seatHolds: [],
  players: [{ seatIndex: 0, userId: 'u1', username: 'Ana' }],
};

async function mount(room: WireRoomState | null) {
  const roomRef = { current: room };
  const gameStateRef = { current: null as WireGameState | null };
  const seatLossRef = { current: null };
  const onSpent = jest.fn();
  const onWatched = jest.fn();
  const view = await renderHook(() => useRejoin(mockSocket, 'u1', roomRef, gameStateRef, seatLossRef, onSpent, onWatched));
  return { ...view, roomRef, onSpent };
}

const said = (roomId: string, code: string) => ({ roomId, code, message: code });

const rejoins = () => emitted.filter((e) => e.event === 'game:rejoin').length;
const RUN = rejoinRun();

describe('useRejoin', () => {
  beforeEach(async () => {
    emitted.length = 0;
    await AsyncStorage.clear();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks again after each step of the schedule, then reports it spent', async () => {
    const { result, unmount, onSpent } = await mount(playing);
    const nothingSent = jest.fn();
    result.current.attempt();

    for (const [step, ms] of RUN.entries()) {
      expect(result.current.failed(said('R1', 'TABLE_UNREACHABLE'), nothingSent)).toBe('retrying');
      await act(async () => jest.advanceTimersByTime(ms - 1));
      expect(rejoins()).toBe(step + 1);
      await act(async () => jest.advanceTimersByTime(1));
      expect(rejoins()).toBe(step + 2);
    }
    expect(result.current.failed(said('R1', 'TABLE_UNREACHABLE'), nothingSent)).toBe('exhausted');
    expect(result.current.failed(said('R1', 'TABLE_UNREACHABLE'), nothingSent)).toBe('stale');
    expect(nothingSent).not.toHaveBeenCalled();
    expect(onSpent.mock.calls).toEqual([[{ cause: said('R1', 'TABLE_UNREACHABLE') }]]);
    result.current.attempt();
    expect(onSpent.mock.calls.at(-1)).toEqual([null]);
    await unmount();
  });

  it('ends on a verdict and ignores a reply for another room', async () => {
    const { result, unmount } = await mount(playing);
    result.current.attempt();

    expect(result.current.failed(said('R2', 'TABLE_UNREACHABLE'), () => {})).toBe('stale');
    expect(result.current.failed(said('R1', 'SEAT_RELEASED'), () => {})).toBe('ended');
    await unmount();
  });

  it('takes a reply naming no room for stale, an ask outstanding or not', async () => {
    const { result, unmount } = await mount(playing);
    const nameless = { code: 'GAME_NOT_FOUND', message: 'gone' };

    expect(result.current.failed(nameless, () => {})).toBe('stale');
    result.current.attempt();
    expect(result.current.failed(nameless, () => {})).toBe('stale');
    await unmount();
  });

  it('arms one retry however many refusals arrive before it fires', async () => {
    const { result, unmount } = await mount(playing);
    result.current.attempt();

    result.current.failed(said('R1', 'TABLE_UNREACHABLE'), () => {});
    result.current.failed(said('R1', 'TABLE_UNREACHABLE'), () => {});
    await act(async () => jest.advanceTimersByTime(60_000));

    expect(rejoins()).toBe(2);
    await unmount();
  });

  it('gives the schedule back once live state answers', async () => {
    const { result, unmount } = await mount(playing);
    result.current.attempt();
    for (const ms of RUN) {
      result.current.failed(said('R1', 'SERVER_ERROR'), () => {});
      await act(async () => jest.advanceTimersByTime(ms));
    }
    expect(result.current.failed(said('R1', 'SERVER_ERROR'), () => {})).toBe('exhausted');

    result.current.answered();
    result.current.attempt();

    expect(result.current.failed(said('R1', 'SERVER_ERROR'), () => {})).toBe('retrying');
    await unmount();
  });

  it('calls a retry that finds nothing to ask for the end of the line', async () => {
    const { result, roomRef, unmount } = await mount(playing);
    const nothingSent = jest.fn();
    result.current.attempt();

    result.current.failed(said('R1', 'SERVER_ERROR'), nothingSent);
    roomRef.current = null;
    await act(async () => jest.advanceTimersByTime(RUN[0]!));

    expect(nothingSent).toHaveBeenCalledTimes(1);
    expect(rejoins()).toBe(1);
    await unmount();
  });

  it('sends nothing once the socket it was set for is gone', async () => {
    const { result, unmount } = await mount(playing);
    result.current.attempt();

    result.current.failed(said('R1', 'SERVER_ERROR'), () => {});
    await unmount();
    await act(async () => jest.advanceTimersByTime(RUN[0]!));

    expect(rejoins()).toBe(1);
  });
});
