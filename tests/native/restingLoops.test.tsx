// tests/native/restingLoops.test.tsx — a frame callback runs only while it has something to move:
// a table at rest registers none, with motion on as with it off.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { act, render, renderHook } from '@testing-library/react-native';
import type { FrameInfo } from 'react-native-reanimated';

const mockControllers: { isActive: boolean; setActive(active: boolean): void }[] = [];
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual<typeof import('react-native-reanimated')>('react-native-reanimated');
  return {
    ...actual,
    __esModule: true,
    useFrameCallback: (cb: (frame: FrameInfo) => void, auto?: boolean) => {
      const controller = actual.useFrameCallback(cb, auto);
      if (!mockControllers.includes(controller)) mockControllers.push(controller);
      return controller;
    },
  };
});
const mockHops = { n: 0, ui: false };
jest.mock('react-native-worklets', () => {
  const actual = jest.requireActual<typeof import('react-native-worklets')>('react-native-worklets');
  return {
    ...actual,
    isRNRuntime: () => !mockHops.ui,
    scheduleOnRN: (...args: Parameters<typeof actual.scheduleOnRN>) => {
      mockHops.n++;
      return actual.scheduleOnRN(...args);
    },
  };
});
import { makeMutable } from 'react-native-reanimated';
import { useLinkHold } from '@/components/table/useLinkHold';
import { useDuring } from '@/lib/motion';
import type { OwnLink } from '@/lib/ownLink';
import { FRAME_MS } from './helpers/frames';
import { setMotion } from './harness/env';
import { PAIR, tableAfter } from './helpers/landing';

const running = () => mockControllers.filter((c) => c.isActive).length;
const frames = (n: number) => act(async () => void jest.advanceTimersByTime(n * FRAME_MS));

beforeEach(() => {
  mockControllers.length = 0;
  mockHops.n = 0;
  mockHops.ui = false;
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('useDuring', () => {
  it('releases its callback the frame its step says no, and registers it again on a wake', async () => {
    const moving = makeMutable(true);
    const view = await renderHook(() => useDuring(() => {
      'worklet';
      return moving.value;
    }, true));
    await frames(5);
    expect(running()).toBe(1);
    moving.value = false;
    await frames(5);
    expect(running()).toBe(0);
    moving.value = true;
    await act(async () => view.result.current());
    await frames(2);
    expect(running()).toBe(1);
    await view.unmount();
  });

  it('does not run before its first wake when it starts asleep', async () => {
    const view = await renderHook(() => useDuring(() => true));
    await frames(5);
    expect(running()).toBe(0);
    await view.unmount();
  });

  it('makes no hop to wake a callback that is already running', async () => {
    const view = await renderHook(() => useDuring(() => true, true));
    await frames(5);
    const before = mockHops.n;
    mockHops.ui = true;
    await act(async () => {
      for (let i = 0; i < 50; i++) view.result.current();
    });
    await frames(5);
    expect(mockHops.n).toBe(before);
    await view.unmount();
  });

  it('registers again on a JS-side wake that arrives as the callback is about to settle', async () => {
    const moving = makeMutable(true);
    const view = await renderHook(() => useDuring(() => {
      'worklet';
      return moving.value;
    }, true));
    await frames(5);
    const setActive = jest.spyOn(mockControllers[0], 'setActive');
    moving.value = false;
    await act(async () => view.result.current());
    expect(setActive).toHaveBeenCalledWith(true);
    await view.unmount();
  });

  it('keeps a callback whose step never says no registered (the planted loop)', async () => {
    const view = await renderHook(() => useDuring(() => true, true));
    await frames(300);
    expect(running()).toBe(1);
    await view.unmount();
  });
});

describe('the table', () => {
  it.each(['on', 'off'] as const)('runs no frame callback at rest, a play down and a seat on move, with reduced motion %s', async (motion) => {
    await setMotion(motion);
    const view = await render(tableAfter({ by: 3, combo: PAIR, turn: 2 }));
    expect(mockControllers.length).toBeGreaterThan(0);
    await frames(300);
    expect(running()).toBe(0);
    await view.unmount();
  });

  it('runs the link hold through its grey ramp only', async () => {
    await setMotion('off');
    const view = await renderHook(({ link }: { link: OwnLink }) => useLinkHold(link), { initialProps: { link: 'up' } });
    await frames(30);
    expect(running()).toBe(0);
    await view.rerender({ link: 'dropped' });
    await frames(3);
    expect(running()).toBe(1);
    await frames(60 * 20);
    expect(running()).toBe(0);
    await view.unmount();
  });
});
