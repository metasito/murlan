// tests/native/cameraRise.test.tsx — home opened by a table that was left: the camera stands in the card of that
// table from home's first render on, before home is told that it is the screen looked at, and comes up out of it.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

import { CAMERA_MS } from '@/components/parts/camera';
import { riseInto } from '@/components/rooms/flightPlan';
import { useCamera } from '@/components/rooms/useCamera';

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
