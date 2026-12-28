// tests/native/cameraBack.test.tsx — a way back pressed while the camera is still flying into a room: the room
// has no screen of its own yet, so unanswered it would leave the game.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...to: unknown[]) => mockPush(...to) } }));

import { CAMERA_MS, FLOWN_MS } from '@/components/parts/camera';
import { useCamera } from '@/components/rooms/useCamera';

const os = Platform.OS;
let asked: Parameters<typeof BackHandler.addEventListener>[1][] = [];
beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  asked = [];
  Platform.OS = 'android';
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, answer) => {
    asked.push(answer);
    return { remove: () => void (asked = asked.filter((other) => other !== answer)) };
  });
});
afterEach(() => {
  Platform.OS = os;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

it('comes home again instead of leaving the game', async () => {
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  expect(asked).toHaveLength(0);
  await act(async () => camera.result.current.enter('online'));
  await pass(CAMERA_MS.in / 2);
  let answered: boolean | null | undefined;
  await act(async () => void (answered = asked.at(-1)?.({ type: 'hardwareBackPress', timeStamp: 0 })));
  expect(answered).toBe(true);
  await pass(CAMERA_MS.in + CAMERA_MS.out + 200);
  expect(mockPush).not.toHaveBeenCalled();
  expect(camera.result.current.trip).toBeNull();
  expect(asked).toHaveLength(0);
});

it('turns round from where it is, and goes no further in than its own swing', async () => {
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  const { clock, heading } = camera.result.current.flight;
  await act(async () => camera.result.current.enter('online'));
  await pass(CAMERA_MS.drawn + FLOWN_MS.in / 2);
  const at = clock.get();
  expect(at).toBeGreaterThan(CAMERA_MS.in * 0.3);
  await act(async () => camera.result.current.pressed.onBack());
  let furthest = at;
  for (let ms = 0; ms < CAMERA_MS.out; ms += 16) {
    await pass(16);
    furthest = Math.max(furthest, clock.get());
    expect(heading.get()).toBe(1);
  }
  expect(furthest - at).toBeLessThan(CAMERA_MS.in * 0.06);
  expect(clock.get()).toBe(0);
  expect(camera.result.current.trip).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});

it('keeps a press made while it turns for when it is home, and the first of two presses that leave', async () => {
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  await act(async () => {
    camera.result.current.enter('online');
    camera.result.current.whenHome(() => camera.result.current.enter('friends'));
    camera.result.current.enter('offline');
  });
  expect(camera.result.current.trip?.mode).toBe('online');
  await pass(CAMERA_MS.drawn + FLOWN_MS.in / 2);
  await act(async () => camera.result.current.pressed.onBack());
  const { whenHome } = camera.result.current;
  await act(async () => whenHome(() => whenHome(() => camera.result.current.enter('friends'))));
  expect(camera.result.current.trip?.mode).toBe('online');
  await pass(CAMERA_MS.out);
  expect(camera.result.current.trip).toMatchObject({ mode: 'friends', way: 'in', turned: false });
});

it('opens the room when nobody asks to go back', async () => {
  const camera = await renderHook(() => useCamera(true, true, () => {}));
  await act(async () => camera.result.current.enter('online'));
  await pass(CAMERA_MS.in + 200);
  expect(mockPush).toHaveBeenCalledWith('/(online)/quickmatch', { inTransition: true });
});

it('opens one screen however often it is asked while home is in front, and another once home is back', async () => {
  const camera = await renderHook(({ focused }: { focused: boolean }) => useCamera(focused, false, () => {}), { initialProps: { focused: true } });
  await act(async () => {
    camera.result.current.enter('online');
    camera.result.current.enter('online');
    camera.result.current.open(() => mockPush('/rules'));
  });
  expect(mockPush.mock.calls).toEqual([['/(online)/quickmatch', { inTransition: true }]]);
  await camera.rerender({ focused: false });
  await camera.rerender({ focused: true });
  await act(async () => camera.result.current.open(() => mockPush('/rules')));
  expect(mockPush).toHaveBeenLastCalledWith('/rules');
});
