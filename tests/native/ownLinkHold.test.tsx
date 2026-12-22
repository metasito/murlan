import { useLayoutEffect } from 'react';
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { renderHook, act } from '@testing-library/react-native';
import type { FrameInfo } from 'react-native-reanimated';
import { useOwnLink } from '@/lib/useOwnLink';
import { useLinkHold } from '@/components/table/useLinkHold';
import type { OwnLink } from '@/lib/ownLink';
import { Reconnect } from '@/lib/theme';
import type { LampRig } from '@/components/table/useLampRig';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';

const mockSteps: ((frame: FrameInfo) => void)[] = [];
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  return {
    ...actual,
    __esModule: true,
    useFrameCallback: (cb: (frame: FrameInfo) => void, auto?: boolean) => (mockSteps.push(cb), actual.useFrameCallback(cb, auto)),
  };
});
const mockReaders: Record<string, () => number> = {};
jest.mock('@/lib/e2eTrace', () => ({
  ...jest.requireActual<object>('@/lib/e2eTrace'),
  useTraceSource: (field: string, read: () => number) => {
    mockReaders[field] = read;
  },
}));

function fakeSocket(connected: boolean) {
  const listeners = new Map<string, Set<() => void>>();
  return {
    connected,
    on(event: string, fn: () => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    off(event: string, fn: () => void) {
      listeners.get(event)?.delete(fn);
    },
    flip(to: boolean) {
      this.connected = to;
      for (const fn of listeners.get(to ? 'connect' : 'disconnect') ?? []) fn();
    },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

const wait = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};

describe("the viewer's own link", () => {
  it('walks drop, reconnecting, give-up and back on the socket and the clock', async () => {
    const socket = fakeSocket(true);
    const { result, unmount } = await renderHook(() => useOwnLink(socket).link);
    expect(result.current).toBe('up');
    await act(async () => socket.flip(false));
    expect(result.current).toBe('dropped');
    await wait(Reconnect.pillAfter);
    expect(result.current).toBe('reconnecting');
    await wait(Reconnect.giveUp - Reconnect.pillAfter);
    expect(result.current).toBe('lost');
    await act(async () => socket.flip(true));
    expect(result.current).toBe('back');
    await wait(Reconnect.back);
    expect(result.current).toBe('up');
    await unmount();
  });

  it('misses no step when the screen takes longer than the step to commit', async () => {
    const socket = fakeSocket(true);
    let commitMs = 0;
    const { result, unmount } = await renderHook(() => {
      const { link } = useOwnLink(socket);
      useLayoutEffect(() => jest.setSystemTime(Date.now() + commitMs), [link]);
      return link;
    });
    commitMs = Reconnect.pillAfter + 100;
    await act(async () => socket.flip(false));
    commitMs = 0;
    await wait(1);
    expect(result.current).toBe('reconnecting');
    commitMs = Reconnect.back + 100;
    await act(async () => socket.flip(true));
    commitMs = 0;
    await wait(1);
    expect(result.current).toBe('up');
    await unmount();
  });

  it('never holds a table whose socket was never up', async () => {
    const socket = fakeSocket(false);
    const { result, unmount } = await renderHook(() => useOwnLink(socket).link);
    await wait(Reconnect.giveUp);
    expect(result.current).toBe('up');
    await unmount();
  });

  it('a second reader arriving mid-outage finds the outage, and leaves the first one in it', async () => {
    const socket = fakeSocket(true);
    const first = await renderHook(() => useOwnLink(socket).link);
    await act(async () => socket.flip(false));
    await wait(Reconnect.pillAfter);
    const second = await renderHook(() => useOwnLink(socket).link);
    await wait(0);
    expect([first.result.current, second.result.current]).toEqual(['reconnecting', 'reconnecting']);
    await second.unmount();
    await first.unmount();
  });

  it('a reader arriving long after a way back nobody watched reads the link as up, not just back', async () => {
    const socket = fakeSocket(true);
    const first = await renderHook(() => useOwnLink(socket).link);
    await act(async () => socket.flip(false));
    await first.unmount();
    socket.flip(true);
    await wait(Reconnect.back);
    const later = await renderHook(() => useOwnLink(socket).link);
    expect(later.result.current).toBe('up');
    await later.unmount();
  });

  it('a reader arriving at the start of an outage nobody watched reads it as new, not as the old one', async () => {
    const socket = fakeSocket(true);
    const first = await renderHook(() => useOwnLink(socket).link);
    await act(async () => socket.flip(false));
    await first.unmount();
    socket.flip(true);
    await wait(Reconnect.giveUp);
    socket.flip(false);
    const later = await renderHook(() => useOwnLink(socket).link);
    expect(later.result.current).toBe('dropped');
    await later.unmount();
  });
});

describe('the table holding its breath', () => {
  it('freezes on the drop, dims on give-up, and lets go on the way back', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const { result, rerender, unmount } = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), {
      initialProps: { link: 'up' },
    });
    expect(result.current.frozen).toBe(false);
    await rerender({ link: 'dropped' });
    expect(rig.freeze).toHaveBeenLastCalledWith(1);
    expect(result.current.frozen).toBe(true);
    await rerender({ link: 'lost' });
    expect(rig.hold).toHaveBeenLastCalledWith('link', Reconnect.lamp, Reconnect.lampRate);
    await rerender({ link: 'back' });
    expect(rig.freeze).toHaveBeenLastCalledWith(0);
    expect(rig.hold).toHaveBeenLastCalledWith('link', null, Reconnect.lampRate);
    expect(result.current.frozen).toBe(false);
    await unmount();
  });

  it('dims a table that mounts already given up, and lets it go on the way back', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const { rerender, unmount } = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), {
      initialProps: { link: 'lost' },
    });
    expect(rig.hold).toHaveBeenLastCalledWith('link', Reconnect.lamp, Reconnect.lampRate);
    await rerender({ link: 'back' });
    expect(rig.hold).toHaveBeenLastCalledWith('link', null, Reconnect.lampRate);
    expect(rig.hold).toHaveBeenCalledTimes(2);
    await unmount();
  });

  it('never holds the lamp level down on a table that mounts with its link up', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const { unmount } = await renderHook(() => useLinkHold('up', rig));
    expect(rig.hold).toHaveBeenCalled();
    expect(rig.hold.mock.calls.every(([, level]) => level === null)).toBe(true);
    await unmount();
  });

  it('holds the clock on the way back until the missed cards have landed, however late they come', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const { result, rerender, unmount } = await renderHook(
      ({ link, missed }: { link: OwnLink; missed: boolean }) => useLinkHold(link, rig, missed),
      { initialProps: { link: 'reconnecting', missed: false } }
    );
    await rerender({ link: 'back', missed: true });
    expect(rig.freeze).toHaveBeenLastCalledWith(0);
    expect(result.current.frozen).toBe(true);
    await rerender({ link: 'back', missed: false });
    expect(result.current.frozen).toBe(false);
    await rerender({ link: 'up', missed: true });
    expect(result.current.frozen).toBe(true);
    await unmount();
  });

  const holdGrey = async (reduced: boolean) => {
    await setMotion(reduced ? 'on' : 'off');
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), { initialProps: { link: 'up' } });
    const seen: number[] = [];
    await view.rerender({ link: 'dropped' });
    seen.push(mockReaders.grey());
    await view.rerender({ link: 'back' });
    seen.push(mockReaders.grey());
    await view.unmount();
    return seen;
  };

  it('fades the grey over frames, so none of it shows before the first one', async () => {
    expect(await holdGrey(false)).toEqual([0, 0]);
  });

  it('ramps the grey in over 300 ms and out over 400 ms', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), { initialProps: { link: 'up' } });
    const greyAfter = async (ms: number) => (await wait(ms), mockReaders.grey());
    await view.rerender({ link: 'dropped' });
    // The ramp starts on the first frame after the change, and the frame clock may be a frame behind that.
    const halfway = (ms: number) => [Reconnect.grey * (0.5 - (2 * FRAME_MS) / ms), Reconnect.grey / 2];
    const [inLow, inHigh] = halfway(Reconnect.greyIn);
    const greyIn = await greyAfter(Reconnect.greyIn / 2);
    expect(greyIn).toBeGreaterThanOrEqual(inLow);
    expect(greyIn).toBeLessThanOrEqual(inHigh);
    expect(await greyAfter(Reconnect.greyIn)).toBe(Reconnect.grey);
    await view.rerender({ link: 'back' });
    const [outHigh, outLow] = halfway(Reconnect.greyOut).map((g) => Reconnect.grey - g);
    const greyOut = await greyAfter(Reconnect.greyOut / 2);
    expect(greyOut).toBeGreaterThanOrEqual(outLow);
    expect(greyOut).toBeLessThanOrEqual(outHigh);
    expect(await greyAfter(Reconnect.greyOut)).toBe(0);
    await view.unmount();
  });

  it('runs the ramp on the frame clock from the first frame after the change, never on time from before it', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), { initialProps: { link: 'up' } });
    const frame = (timestamp: number) => mockSteps.at(-1)!({ timeSincePreviousFrame: 16, timestamp, timeSinceFirstFrame: 0 });
    await view.rerender({ link: 'dropped' });
    frame(33);
    expect(mockReaders.grey()).toBe(0);
    frame(63);
    expect(mockReaders.grey()).toBeCloseTo(Reconnect.grey / 10, 6);
    frame(233);
    expect(mockReaders.grey()).toBeCloseTo((Reconnect.grey * 200) / Reconnect.greyIn, 6);
    await view.unmount();
  });

  it('applies and removes the grey at once under reduced motion', async () => {
    expect(await holdGrey(true)).toEqual([Reconnect.grey, 0]);
  });

  it.each([false, true])('stays greyed until the grey has faded out, not only while the link is held (reduced motion %s)', async (reduced) => {
    await setMotion(reduced ? 'on' : 'off');
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), { initialProps: { link: 'up' } });
    const seen = [view.result.current.greyed];
    await view.rerender({ link: 'lost' });
    seen.push(view.result.current.greyed);
    await wait(Reconnect.greyIn + 50);
    await view.rerender({ link: 'back' });
    seen.push(view.result.current.greyed);
    await wait(Reconnect.greyOut / 2);
    seen.push(view.result.current.greyed);
    await wait(Reconnect.greyOut);
    seen.push(view.result.current.greyed);
    await view.unmount();
    expect(seen).toEqual(reduced ? [false, true, false, false, false] : [false, true, true, true, false]);
  });

  it('stops being greyed after a hold that ended before the grey ever moved', async () => {
    const rig = { freeze: jest.fn<(amount: number) => void>(), hold: jest.fn<LampRig['hold']>() };
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link, rig), { initialProps: { link: 'up' } });
    const frame = (ms: number) => mockSteps.at(-1)!({ timeSincePreviousFrame: ms, timestamp: 0, timeSinceFirstFrame: 0 });
    await view.rerender({ link: 'dropped' });
    frame(16);
    const during = [view.result.current.greyed, mockReaders.grey()];
    await view.rerender({ link: 'up' });
    await act(async () => {
      frame(16);
      frame(16);
    });
    await wait(Reconnect.greyOut);
    const after = [view.result.current.greyed, mockReaders.grey()];
    await view.unmount();
    expect({ during, after }).toEqual({ during: [true, 0], after: [false, 0] });
  });
});
