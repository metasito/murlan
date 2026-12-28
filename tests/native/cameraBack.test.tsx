// tests/native/cameraBack.test.tsx — a way back pressed while the camera is still flying into a room: the room
// has no screen of its own yet, so unanswered it would leave the game.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { BackHandler, Platform } from 'react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...to: unknown[]) => mockPush(...to) } }));

import { CAMERA_MS } from '@/components/parts/camera';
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
  expect(mockPush.mock.calls).toEqual([['/(online)/quickmatch']]);
  await camera.rerender({ focused: false });
  await camera.rerender({ focused: true });
  await act(async () => camera.result.current.open(() => mockPush('/rules')));
  expect(mockPush).toHaveBeenLastCalledWith('/rules');
});
