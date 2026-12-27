// tests/native/cameraRise.test.tsx — home opened by a table that was left: the camera stands in the card of that
// table from home's first render on, before home is told that it is the screen looked at, and comes up out of it.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

import { CAMERA_MS, FLOWN_MS } from '@/components/parts/camera';
import { riseInto } from '@/components/rooms/flightPlan';
import { useCamera } from '@/components/rooms/useCamera';
import * as feedback from '@/lib/device/feedback';
import { setMotion } from './harness/env';

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

it('stands in the card until home is looked at, and then comes up out of it', async () => {
  riseInto('offline');
  const onRise = jest.fn();
  const camera = await renderHook(({ focused }: { focused: boolean }) => useCamera(focused, true, onRise), { initialProps: { focused: false } });
  const { heading, to } = camera.result.current.flight;
  expect([heading.get(), to.get()]).toEqual([-1, 'table']);
  expect(onRise).not.toHaveBeenCalled();

  await camera.rerender({ focused: true });
  expect(onRise).toHaveBeenCalledWith('offline');
  expect(camera.result.current.passing).toBe('offline');
  expect([heading.get(), to.get()]).toEqual([-1, 'table']);

  await act(async () => void jest.advanceTimersByTime(CAMERA_MS.drawn + CAMERA_MS.out + 200));
  expect(camera.result.current.passing).toBeNull();
});

it('stands in the card from the first render of a home that is looked at from the start', async () => {
  riseInto('offline');
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  const { heading, to } = camera.result.current.flight;
  expect([heading.get(), to.get()]).toEqual([-1, 'table']);

  await act(async () => void jest.advanceTimersByTime(CAMERA_MS.drawn + CAMERA_MS.out + 200));
  expect(camera.result.current.passing).toBeNull();
  expect(heading.get()).toBe(1);
});

it('is at rest in a home nobody came back to from a table', async () => {
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  expect([camera.result.current.flight.heading.get(), camera.result.current.flight.to.get()]).toEqual([1, 'room']);
});

it('is heard once a flight, and never by a player who asked for less motion', async () => {
  const event = jest.spyOn(feedback, 'event');
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  await act(async () => camera.result.current.dive('offline', () => {}));
  await act(async () => void jest.advanceTimersByTime(FLOWN_MS.table + 200));
  expect(event.mock.calls).toEqual([[[{ kind: 'camera', ms: FLOWN_MS.table }]]]);
  await camera.unmount();

  event.mockClear();
  await setMotion('on');
  const calm = await renderHook(() => useCamera(true, true, () => {}));
  const open = jest.fn();
  await act(async () => calm.result.current.dive('offline', open));
  await act(async () => calm.result.current.enter('online'));
  await act(async () => void jest.advanceTimersByTime(2000));
  expect(open).toHaveBeenCalled();
  expect(event).not.toHaveBeenCalled();
  event.mockRestore();
});

it('stays inside the card until the table lies over home, not only until home is no longer the screen looked at', async () => {
  type Seen = { focused: boolean; covered: boolean };
  const camera = await renderHook(({ focused, covered }: Seen) => useCamera(focused, true, () => {}, undefined, covered), { initialProps: { focused: true, covered: false } });
  await act(async () => camera.result.current.dive('offline', () => {}));
  await act(async () => void jest.advanceTimersByTime(FLOWN_MS.table + 200));
  const inside = camera.result.current.flight.clock.get();
  expect(inside).toBeGreaterThan(0);

  await camera.rerender({ focused: false, covered: false });
  expect(camera.result.current.passing).toBe('offline');
  expect(camera.result.current.flight.clock.get()).toBe(inside);

  await camera.rerender({ focused: false, covered: true });
  expect(camera.result.current.passing).toBeNull();
  expect(camera.result.current.flight.clock.get()).toBe(0);
});

it('can fly again when home is back without ever having been covered', async () => {
  const camera = await renderHook(({ focused }: { focused: boolean }) => useCamera(focused, true, () => {}, undefined, false), { initialProps: { focused: true } });
  await act(async () => camera.result.current.dive('offline', () => {}));
  await act(async () => void jest.advanceTimersByTime(FLOWN_MS.table + 200));
  await camera.rerender({ focused: false });
  await camera.rerender({ focused: true });
  expect(camera.result.current.passing).toBeNull();
});
