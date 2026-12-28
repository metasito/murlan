// tests/native/bannerSwipe.test.tsx — a swipe up puts the banner away, and a finger resting on it stops its clock.
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import React from 'react';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import NotificationBanner, { SLIDE_DURATION } from '@/components/NotificationBanner';
import type { NotificationData } from '@/context/NotificationContext';
import { setMotionPreference } from '@/lib/accessibility';
import { getAnimatedStyle } from './harness/animatedStyle';

const METRICS = {
  frame: { x: 0, y: 0, width: 844, height: 390 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const HOLD = 4000;
const NOTICE: NotificationData = { type: 'afk', title: 'online2', message: 'idle', duration: HOLD };

async function advance(ms: number) {
  for (let t = 0; t < ms; t += 16) await act(async () => void jest.advanceTimersByTime(16));
}

async function shown(notification: NotificationData) {
  const onDismiss = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <NotificationBanner over="table" notification={notification} onDismiss={onDismiss} />
    </SafeAreaProvider>
  );
  await advance(SLIDE_DURATION + 100);
  return onDismiss;
}

const finger = () => createGestureController(getByGestureTestId('notification-swipe'));
const travel = () => {
  const { transform } = getAnimatedStyle(screen.getByTestId('notification-banner')) as { transform: { translateY: number }[] };
  return transform[0].translateY;
};

describe('a finger on the notification banner', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    setMotionPreference('off');
  });
  afterEach(async () => {
    await act(async () => setMotionPreference('system'));
    jest.useRealTimers();
  });

  it('puts it away by a swipe up, once, and answers nothing', async () => {
    const onPress = jest.fn();
    const onDismiss = await shown({ ...NOTICE, sticky: true, onPress });
    const swipe = finger();
    await act(async () => {
      swipe.begin();
      swipe.activate({ translationY: -10 });
      swipe.update({ translationY: -40 });
    });
    expect(travel()).toBeCloseTo(-40);
    await act(async () => swipe.end({ translationY: -40 }));
    await advance(16);
    // What a browser does with a flick: the press it held back 50 ms, and a click where that began.
    const body = screen.getByRole('button', { name: 'online2. idle' });
    await fireEvent(body, 'pressIn');
    await fireEvent.press(body);
    await advance(4 * SLIDE_DURATION);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('comes back down when it is let go on its way back, and still answers a press', async () => {
    const onPress = jest.fn();
    const onDismiss = await shown({ ...NOTICE, sticky: true, onPress });
    const swipe = finger();
    await act(async () => {
      swipe.begin();
      swipe.activate({ translationY: -10 });
      swipe.update({ translationY: -12 });
      swipe.end({ translationY: -12 });
    });
    await advance(2 * SLIDE_DURATION);
    expect(travel()).toBeCloseTo(0);
    expect(onDismiss).not.toHaveBeenCalled();
    // A screen reader's: a click with no press before it.
    await fireEvent.press(screen.getByRole('button', { name: 'online2. idle' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('stops its clock while it rests, and leaves it the time it had', async () => {
    const onDismiss = await shown(NOTICE);
    await advance(HOLD / 2);
    const rest = finger();
    await act(async () => rest.begin());
    await advance(3 * HOLD);
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => rest.fail());
    await advance(HOLD / 2 - 300);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(travel()).toBeCloseTo(0);
    await advance(2 * SLIDE_DURATION + 100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('takes a tap for a tap, and a long rest for none', async () => {
    const onPress = jest.fn();
    const onDismiss = await shown({ ...NOTICE, sticky: true, onPress });
    const user = userEvent.setup({ advanceTimers: (ms) => jest.advanceTimersByTime(ms) });
    await user.longPress(screen.getByRole('button', { name: 'online2. idle' }), { duration: 1500 });
    await advance(4 * SLIDE_DURATION);
    expect(onPress).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'online2. idle' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('under reduced motion is not followed, and still puts it away', async () => {
    setMotionPreference('on');
    const onDismiss = await shown(NOTICE);
    const swipe = finger();
    await act(async () => {
      swipe.begin();
      swipe.activate({ translationY: -10 });
      swipe.update({ translationY: -40 });
    });
    expect(travel()).toBeCloseTo(0);
    await act(async () => swipe.end({ translationY: -40 }));
    await advance(50);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
